import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

async function resolveGitHubRepo(
  workspaceRoot: string,
): Promise<{ owner?: string; repo?: string }> {
  if (process.env.GITHUB_OWNER && process.env.GITHUB_REPO) {
    return { owner: process.env.GITHUB_OWNER, repo: process.env.GITHUB_REPO };
  }
  try {
    const { stdout } = await execFileAsync("git", ["remote", "get-url", "origin"], {
      cwd: workspaceRoot,
    });
    const match = /github\.com[:/]([^/]+)\/([^/\s]+?)(?:\.git)?$/.exec(stdout.trim());
    if (match?.[1] && match?.[2]) {
      return {
        owner: process.env.GITHUB_OWNER || match[1],
        repo: process.env.GITHUB_REPO || match[2],
      };
    }
  } catch {
    // Not a git repo or no origin remote
  }
  return {};
}
import type { EventPayload, EventTopic } from "@nightshift/protocol";
import {
  DiscordAdapter,
  EmailAdapter,
  GitHubAdapter,
  SlackAdapter,
  dispatchReport,
  synthesizeReport,
  type ReportAdapter,
} from "@nightshift/reporters";
import {
  StateStore,
  compilePromptToDAG,
  dagToInitialTasks,
  evaluateClarification,
  type ReportChannel,
  type RunManifest,
  type TriggerType,
  type WorkflowDAG,
} from "@nightshift/workflow-engine";
import type { AgentHost } from "../agent/host.js";
import { SonarQubeClient } from "./sonarqube-client.js";
import { TirionAdapter } from "./tirion-adapter.js";

export interface NightShiftOrchestratorOptions {
  workspaceRoot: string;
  agentHost?: AgentHost;
  emitEvent: <T extends EventTopic>(topic: T, payload: EventPayload<T>) => void;
}

/**
 * Coordinates Omega VM runs using the `.nightshift/` Filesystem-as-State Engine,
 * Tirion coding worker, SonarQube Cloud Quality Gate, and Morning Reporters.
 */
export class NightShiftOrchestrator {
  readonly store: StateStore;
  private readonly tirion = new TirionAdapter();
  private readonly sonar = new SonarQubeClient();

  constructor(private readonly opts: NightShiftOrchestratorOptions) {
    this.store = new StateStore(opts.workspaceRoot);
  }

  clarify(prompt: string, triggerType: TriggerType) {
    return evaluateClarification(prompt, triggerType);
  }

  compile(prompt: string, answers?: Record<string, string>) {
    const dag = compilePromptToDAG(prompt, answers);
    const tasks = dagToInitialTasks(dag, 3);
    return { dag, tasks };
  }

  async startRun(input: {
    prompt: string;
    triggerType: TriggerType;
    dag: WorkflowDAG;
    channels: ReportChannel[];
    maxRetries: number;
  }): Promise<{ runId: string; branch: string }> {
    const runId = `run_${new Date().toISOString().slice(0, 10).replace(/-/g, "")}_${crypto.randomBytes(3).toString("hex")}`;
    const branch = `nightshift/${runId}`;
    const tasks = dagToInitialTasks(input.dag, input.maxRetries);

    const manifest: RunManifest = {
      runId,
      prompt: input.prompt,
      triggerType: input.triggerType,
      branch,
      status: "running",
      prMode: "ready",
      maxRetries: input.maxRetries,
      channels: input.channels,
      startedAt: new Date().toISOString(),
      dag: input.dag,
    };

    await this.store.initRun(manifest, tasks);

    if (process.env.NIGHTSHIFT_MOCK_MODE !== "true") {
      await execFileAsync("git", ["checkout", "-b", branch], {
        cwd: this.opts.workspaceRoot,
      }).catch(() => {});
    }

    // Execute overnight loop asynchronously so RPC returns immediately
    void this.executeRunLoop(runId).catch((err) => {
      console.error(`[nightshift] Run ${runId} failed:`, err);
    });

    return { runId, branch };
  }

  async getStatus(runId: string) {
    const [manifest, tasks] = await Promise.all([
      this.store.readManifest(runId),
      this.store.readTasks(runId),
    ]);
    return { manifest, tasks };
  }

  async readMemory(runId?: string) {
    const globalMemory = await this.store.readGlobalMemory();
    if (!runId) return { globalMemory };

    const dir = this.store.runDir(runId);
    const findings = await fs.readFile(path.join(dir, "findings.md"), "utf8").catch(() => undefined);
    const report = await fs.readFile(path.join(dir, "report.md"), "utf8").catch(() => undefined);
    return { globalMemory, findings, report };
  }

  async runSonarScan(runId: string) {
    const manifest = await this.store.readManifest(runId);
    const result = await this.sonar.scanAndEvaluate(this.opts.workspaceRoot, manifest.branch);
    await this.store.writeFindings(runId, result.findingsMarkdown);
    this.opts.emitEvent("sonarqube.gateEvaluated", {
      runId,
      gateStatus: result.gateStatus,
      issueCount: result.issues.length,
    });
    return {
      gateStatus: result.gateStatus,
      issueCount: result.issues.length,
      findingsMarkdown: result.findingsMarkdown,
    };
  }

  async dispatchMorningReport(runId: string, channels: ReportChannel[]) {
    const manifest = await this.store.readManifest(runId);
    const tasks = await this.store.readTasks(runId);
    const findingsPath = path.join(this.store.runDir(runId), "findings.md");
    const findingsMd = await fs.readFile(findingsPath, "utf8").catch(() => "_No findings._");
    const gateStatus: "OK" | "ERROR" = manifest.prMode === "ready" ? "OK" : "ERROR";

    const compiled = synthesizeReport(manifest, tasks, findingsMd, gateStatus);
    await this.store.writeReport(runId, compiled.markdown);

    const mockMode = process.env.NIGHTSHIFT_MOCK_MODE === "true";
    const adapters: ReportAdapter[] = [];
    if (channels.includes("github")) {
      const { owner, repo } = await resolveGitHubRepo(this.opts.workspaceRoot);
      adapters.push(
        new GitHubAdapter({
          token: process.env.GITHUB_TOKEN,
          owner,
          repo,
          mockMode,
        }),
      );
    }
    if (channels.includes("discord")) {
      adapters.push(
        new DiscordAdapter({
          webhookUrl: process.env.DISCORD_WEBHOOK_URL,
          mockMode,
        }),
      );
    }
    if (channels.includes("slack")) {
      adapters.push(
        new SlackAdapter({
          webhookUrl: process.env.SLACK_WEBHOOK_URL,
          mockMode,
        }),
      );
    }
    if (channels.includes("email")) {
      adapters.push(
        new EmailAdapter({
          resendApiKey: process.env.RESEND_API_KEY,
          from: process.env.EMAIL_FROM,
          to: process.env.EMAIL_TO,
          mockMode,
        }),
      );
    }

    const results = await dispatchReport(compiled, adapters);
    return { prUrl: compiled.prUrl, results };
  }

  private async executeRunLoop(runId: string): Promise<void> {
    let manifest = await this.store.readManifest(runId);

    while (true) {
      const task = await this.store.nextRunnableTask(runId);
      if (!task) break;

      await this.store.updateTaskStatus(runId, task.id, "[/]");
      this.opts.emitEvent("workflow.stepUpdated", {
        runId,
        taskId: task.id,
        status: "[/]",
        retryCount: task.retries,
      });

      if (task.role === "scanner") {
        await this.runSonarScan(runId);
        await this.store.updateTaskStatus(runId, task.id, "[x]");
        this.opts.emitEvent("workflow.stepUpdated", {
          runId,
          taskId: task.id,
          status: "[x]",
          retryCount: task.retries,
        });
        continue;
      }

      if (task.role === "reporter") {
        await this.dispatchMorningReport(runId, manifest.channels);
        await this.store.updateTaskStatus(runId, task.id, "[x]");
        this.opts.emitEvent("workflow.stepUpdated", {
          runId,
          taskId: task.id,
          status: "[x]",
          retryCount: task.retries,
        });
        continue;
      }

      if (task.role === "verifier") {
        const sq = await this.runSonarScan(runId);
        if (sq.gateStatus === "OK") {
          await this.store.updateTaskStatus(runId, task.id, "[x]");
        } else if (task.retries < manifest.maxRetries) {
          await this.store.updateTaskStatus(runId, task.id, "[ ]", true);
          await this.store.appendGlobalMemory(
            `SonarQube gate failed on ${runId}/${task.id}; retrying (${task.retries + 1}/${manifest.maxRetries}).`,
          );
          continue;
        } else {
          manifest = { ...manifest, prMode: "draft-needs-review" };
          await this.store.writeManifest(manifest);
          await this.store.updateTaskStatus(runId, task.id, "[!]");
        }
        continue;
      }

      // Tirion coding worker (or OpenCode fallback when TIRION_API_KEY is unset)
      const mem = await this.readMemory(runId);
      const res = await this.tirion.executeTask({
        workspaceRoot: this.opts.workspaceRoot,
        userPrompt: manifest.prompt,
        task,
        globalMemory: mem.globalMemory,
        findingsMarkdown: mem.findings ?? "",
        agentHost: this.opts.agentHost,
      });

      if (res.memoryNote) {
        await this.store.appendGlobalMemory(res.memoryNote);
      }

      if (res.ok) {
        if (process.env.NIGHTSHIFT_MOCK_MODE !== "true") {
          await execFileAsync("git", ["add", "-A"], { cwd: this.opts.workspaceRoot }).catch(() => {});
          await execFileAsync(
            "git",
            ["commit", "-m", `nightshift(${task.id}): ${task.title}`],
            { cwd: this.opts.workspaceRoot },
          ).catch(() => {});
        }
        await this.store.updateTaskStatus(runId, task.id, "[x]");
        this.opts.emitEvent("workflow.stepUpdated", {
          runId,
          taskId: task.id,
          status: "[x]",
          retryCount: task.retries,
        });
      } else if (task.retries < manifest.maxRetries) {
        await this.store.updateTaskStatus(runId, task.id, "[ ]", true);
      } else {
        manifest = { ...manifest, prMode: "draft-needs-review" };
        await this.store.writeManifest(manifest);
        await this.store.updateTaskStatus(runId, task.id, "[!]");
      }
    }

    if (process.env.NIGHTSHIFT_MOCK_MODE !== "true") {
      await execFileAsync("git", ["add", ".nightshift"], { cwd: this.opts.workspaceRoot }).catch(() => {});
      await execFileAsync(
        "git",
        ["commit", "-m", `chore(nightshift): persist state for ${runId}`],
        { cwd: this.opts.workspaceRoot },
      ).catch(() => {});
      await execFileAsync("git", ["push", "-u", "origin", manifest.branch], {
        cwd: this.opts.workspaceRoot,
      }).catch(() => {});
    }

    manifest = {
      ...manifest,
      status: "completed",
      finishedAt: new Date().toISOString(),
    };
    await this.store.writeManifest(manifest);
    this.opts.emitEvent("workflow.stepUpdated", {
      runId,
      taskId: "run",
      status: "[x]",
      retryCount: 0,
    });
  }
}
