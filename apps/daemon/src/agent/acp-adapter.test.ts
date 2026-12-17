import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { AcpAdapter } from "./acp-adapter.js";
import { AcpSessionStore } from "./acp-session-store.js";
import type { NormalizedAgentEvent } from "./types.js";

const sdkUrl = pathToFileURL(createRequire(import.meta.url).resolve("@agentclientprotocol/sdk")).href;

/** A tiny ACP agent: streams a reply, makes one edit after asking permission, sends a plan. */
const MOCK_AGENT = `
import * as acp from ${JSON.stringify(sdkUrl)};
import { Readable, Writable } from "node:stream";
let n = 0;
const app = acp.agent({ name: "mock" })
  .onRequest("initialize", () => ({
    protocolVersion: acp.PROTOCOL_VERSION,
    agentCapabilities: { loadSession: true },
    agentInfo: { name: "mock", version: "9.9.9" },
    authMethods: [],
  }))
  .onRequest("session/new", () => ({
    sessionId: "s" + (++n),
    configOptions: [{ id: "model", name: "Model", category: "model", type: "select", currentValue: "m1",
      options: [{ value: "m1", name: "Model One" }, { value: "m2", name: "Model Two" }] }],
  }))
  .onRequest("session/load", () => ({}))
  .onRequest("session/prompt", async ({ params, client }) => {
    const sessionId = params.sessionId;
    const send = (update) => client.notify("session/update", { sessionId, update });
    await send({ sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "Thinking" } });
    await send({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Hello " } });
    await send({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "world" } });
    await send({ sessionUpdate: "tool_call", toolCallId: "t1", title: "Edit a.txt", kind: "edit", status: "pending",
      locations: [{ path: "a.txt" }] });
    const perm = await client.request("session/request_permission", {
      sessionId,
      toolCall: { toolCallId: "t1", title: "Edit a.txt", kind: "edit" },
      options: [
        { optionId: "yes", name: "Allow", kind: "allow_once" },
        { optionId: "no", name: "Reject", kind: "reject_once" },
      ],
    });
    const allowed = perm.outcome.outcome === "selected" && perm.outcome.optionId === "yes";
    await send({ sessionUpdate: "tool_call_update", toolCallId: "t1", status: allowed ? "completed" : "failed",
      content: [{ type: "diff", path: "a.txt", oldText: "a", newText: "b" }] });
    await send({ sessionUpdate: "plan", entries: [{ content: "Step", priority: "high", status: "completed" }] });
    return { stopReason: "end_turn" };
  });
app.connect(acp.ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin)));
`;

describe("AcpAdapter", () => {
  const dirs: string[] = [];
  const adapters: AcpAdapter[] = [];

  afterEach(async () => {
    for (const a of adapters.splice(0)) await a.stop();
    for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });

  async function setup() {
    const dir = await mkdtemp(path.join(os.tmpdir(), "browcode-acp-"));
    dirs.push(dir);
    const script = path.join(dir, "mock-agent.mjs");
    await writeFile(script, MOCK_AGENT, "utf8");
    const adapter = new AcpAdapter(
      {
        id: "mock",
        displayName: "Mock",
        command: process.execPath,
        args: [script],
        binEnv: "BROWCODE_MOCK_BIN_UNSET",
        installHint: "install it",
        signInHint: "sign in",
        termsUrl: "https://example.com/terms",
      },
      new AcpSessionStore("mock", path.join(dir, "data")),
    );
    adapters.push(adapter);
    const events: NormalizedAgentEvent[] = [];
    adapter.onEvent((e) => events.push(e));
    await adapter.start(dir);
    return { adapter, events };
  }

  function waitFor(events: NormalizedAgentEvent[], pred: (e: NormalizedAgentEvent) => boolean, ms = 10_000) {
    return new Promise<NormalizedAgentEvent>((resolve, reject) => {
      const started = Date.now();
      const tick = () => {
        const found = events.find(pred);
        if (found) return resolve(found);
        if (Date.now() - started > ms) return reject(new Error("timed out waiting for event"));
        setTimeout(tick, 20);
      };
      tick();
    });
  }

  it("runs a turn: streams text, asks permission, records the edit and the plan", async () => {
    const { adapter, events } = await setup();
    const session = await adapter.createSession({ title: "New Chat" });
    expect(session.adapterId).toBe("mock");
    expect((await adapter.listModels()).map((m) => m.modelId)).toEqual(["m1", "m2"]);

    await adapter.sendPrompt({ sessionId: session.id, text: "Change a.txt", attachments: [] });

    const perm = await waitFor(events, (e) => e.topic === "agent.permission.requested");
    const { permissionId } = perm.payload as { permissionId: string };
    await adapter.respondPermission({ sessionId: session.id, permissionId, decision: "once" });

    await waitFor(
      events,
      (e) => e.topic === "agent.status" && (e.payload as { status: string }).status === "idle",
    );

    const { messages, session: after } = await adapter.getSessionHistory(session.id);
    expect(after.title).toBe("Change a.txt");
    expect(messages.map((m) => m.role)).toEqual(["user", "assistant"]);
    const parts = messages[1]!.parts;
    expect(parts.find((p) => p.partType === "text")).toMatchObject({ text: "Hello world" });
    expect(parts.find((p) => p.partType === "reasoning")).toMatchObject({ text: "Thinking" });
    const edit = parts.find((p) => p.partType === "tool" && p.callId === "t1");
    expect(edit).toMatchObject({ toolName: "edit", status: "completed", diffs: [{ path: "a.txt", before: "a", after: "b" }] });
    expect(parts.some((p) => p.partType === "tool" && p.toolName === "todowrite")).toBe(true);

    const sessions = await adapter.listSessions();
    expect(sessions.map((s) => s.id)).toEqual([session.id]);
  });

  it("auto-approves in yolo mode and reports itself unavailable without its binary", async () => {
    const { adapter, events } = await setup();
    adapter.setMode("yolo");
    const session = await adapter.createSession();
    await adapter.sendPrompt({ sessionId: session.id, text: "go", attachments: [] });
    await waitFor(
      events,
      (e) => e.topic === "agent.status" && (e.payload as { status: string }).status === "idle",
    );
    expect(events.some((e) => e.topic === "agent.permission.requested")).toBe(false);

    const missing = new AcpAdapter({
      id: "missing",
      displayName: "Missing",
      command: "definitely-not-a-real-agent-binary",
      args: [],
      binEnv: "BROWCODE_MISSING_BIN_UNSET",
      installHint: "install it",
      signInHint: "sign in",
      termsUrl: "https://example.com",
    });
    expect(await missing.healthCheck()).toEqual({ available: false, reason: "install it" });
  });
});
