import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { TaskItem } from "@nightshift/workflow-engine";

const execFileAsync = promisify(execFile);

export interface TirionExecutionInput {
  workspaceRoot: string;
  task: TaskItem;
  globalMemory: string;
  findingsMarkdown: string;
}

export interface TirionExecutionResult {
  ok: boolean;
  summary: string;
  memoryNote?: string;
  mocked?: boolean;
}

/**
 * Adapter for Sonar's Tirion coding agent inside an Omega VM.
 * Uses `TIRION_BIN` when live credentials are configured, or deterministic dry-run in mock mode.
 */
export class TirionAdapter {
  private readonly bin = process.env.TIRION_BIN || "tirion";
  private readonly mockMode =
    process.env.NIGHTSHIFT_MOCK_MODE === "true" || !process.env.TIRION_API_KEY;

  async executeTask(input: TirionExecutionInput): Promise<TirionExecutionResult> {
    if (this.mockMode) {
      return {
        ok: true,
        mocked: true,
        summary: `[mock-tirion] Executed ${input.task.id}: ${input.task.title}`,
        memoryNote: `Completed ${input.task.id} (${input.task.role}) in mock mode.`,
      };
    }

    const prompt = [
      `Task (${input.task.id}): ${input.task.title}`,
      "",
      "## Repository Memory (.nightshift/memory.md)",
      input.globalMemory,
      "",
      "## Current Findings",
      input.findingsMarkdown,
    ].join("\n");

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
}
