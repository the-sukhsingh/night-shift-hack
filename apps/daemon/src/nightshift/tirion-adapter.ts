import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { TaskItem } from "@nightshift/workflow-engine";
import type { AgentHost } from "../agent/host.js";

const execFileAsync = promisify(execFile);

export interface TirionExecutionInput {
  workspaceRoot: string;
  userPrompt: string;
  task: TaskItem;
  globalMemory: string;
  findingsMarkdown: string;
  agentHost?: AgentHost;
}

export interface TirionExecutionResult {
  ok: boolean;
  summary: string;
  memoryNote?: string;
  mocked?: boolean;
}

/**
 * Adapter for Sonar's Tirion coding agent inside an Omega VM.
 * Priority:
 * 1. Mock mode (`NIGHTSHIFT_MOCK_MODE=true`)
 * 2. Live Tirion CLI (`TIRION_API_KEY` set)
 * 3. Live bundled OpenCode agent via `AgentHost` (when `TIRION_API_KEY` is not yet configured)
 */
export class TirionAdapter {
  private readonly bin = process.env.TIRION_BIN || "tirion";

  async executeTask(input: TirionExecutionInput): Promise<TirionExecutionResult> {
    if (process.env.NIGHTSHIFT_MOCK_MODE === "true") {
      return {
        ok: true,
        mocked: true,
        summary: `[mock-tirion] Executed ${input.task.id}: ${input.task.title}`,
        memoryNote: `Completed ${input.task.id} (${input.task.role}) in mock mode.`,
      };
    }

    const prompt = [
      `User Goal: ${input.userPrompt}`,
      `Current Task (${input.task.id}): ${input.task.title}`,
      "",
      "## Repository Memory (.nightshift/memory.md)",
      input.globalMemory,
      "",
      "## Current Findings",
      input.findingsMarkdown,
      "",
      "Execute this task directly in the workspace files. Keep changes clean and focused.",
    ].join("\n");

    if (process.env.TIRION_API_KEY) {
      try {
        const { stdout } = await execFileAsync(this.bin, ["run", "--prompt", prompt], {
          cwd: input.workspaceRoot,
          timeout: 15 * 60 * 1000,
          env: process.env,
        });
        return {
          ok: true,
          summary: stdout.trim() || `Tirion completed ${input.task.id}`,
          memoryNote: `Tirion completed ${input.task.id}: ${input.task.title}`,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { ok: false, summary: `Tirion failed on ${input.task.id}: ${msg}` };
      }
    }

    if (input.agentHost) {
      try {
        const adapter = await input.agentHost.getReadyAdapter("opencode");
        adapter.setMode("yolo");
        const session = await adapter.createSession({ title: input.task.title });

        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => {
            unsub();
            reject(new Error("OpenCode agent timed out after 10m"));
          }, 10 * 60 * 1000);

          const unsub = input.agentHost!.onEvent((ev) => {
            if (ev.topic === "agent.status") {
              const payload = ev.payload as { sessionId?: string; status?: string };
              if (payload.sessionId === session.id && payload.status === "idle") {
                clearTimeout(timer);
                unsub();
                resolve();
              }
            }
          });

          void adapter
            .sendPrompt({ sessionId: session.id, text: prompt, attachments: [] })
            .catch((err) => {
              clearTimeout(timer);
              unsub();
              reject(err);
            });
        });

        return {
          ok: true,
          summary: `OpenCode worker completed ${input.task.id}`,
          memoryNote: `Completed ${input.task.id}: ${input.task.title}`,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { ok: false, summary: `Agent execution failed on ${input.task.id}: ${msg}` };
      }
    }

    return {
      ok: true,
      mocked: true,
      summary: `[mock-tirion] Executed ${input.task.id}: ${input.task.title}`,
      memoryNote: `Completed ${input.task.id} (${input.task.role}) in mock mode.`,
    };
  }
}
