import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { NightShiftOrchestrator } from "./omega-orchestrator.js";

const tempDirs: string[] = [];

async function makeTempWs() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "nightshift-daemon-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((d) => fs.rm(d, { recursive: true, force: true })));
});

describe("NightShiftOrchestrator (Mock Mode)", () => {
  it("runs a compiled workflow end-to-end and persists .nightshift state files", async () => {
    process.env.NIGHTSHIFT_MOCK_MODE = "true";
    const ws = await makeTempWs();
    const events: string[] = [];

    const orchestrator = new NightShiftOrchestrator({
      workspaceRoot: ws,
      emitEvent: (topic) => {
        events.push(topic);
      },
    });

    const clarify = orchestrator.clarify("Fix SonarQube blockers and post to Slack", "adhoc");
    expect(clarify.needsClarification).toBe(false);

    const { dag } = orchestrator.compile("Fix SonarQube blockers and post to Slack");
    const { runId, branch } = await orchestrator.startRun({
      prompt: "Fix SonarQube blockers and post to Slack",
      triggerType: "adhoc",
      dag,
      channels: ["github", "slack"],
      maxRetries: 3,
    });

    expect(branch).toBe(`nightshift/${runId}`);

    // Wait briefly for async mock run loop to complete
    for (let i = 0; i < 40; i++) {
      const status = await orchestrator.getStatus(runId);
      if (status.manifest.status === "completed") break;
      await new Promise((r) => setTimeout(r, 25));
    }

    const final = await orchestrator.getStatus(runId);
    expect(final.manifest.status).toBe("completed");
    expect(final.tasks.every((t) => t.status === "[x]")).toBe(true);

    const mem = await orchestrator.readMemory(runId);
    expect(mem.globalMemory).toContain("mock mode");
    expect(mem.findings).toContain("Quality Gate");
    expect(mem.report).toContain("NightShift Morning Report");
    expect(events).toContain("workflow.stepUpdated");
    expect(events).toContain("sonarqube.gateEvaluated");
  });
});
