import http from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { OpenCodeAdapter } from "./opencode-adapter.js";
import type { NormalizedAgentEvent } from "./types.js";

describe("OpenCodeAdapter", () => {
  const servers: http.Server[] = [];

  afterEach(async () => {
    while (servers.length > 0) {
      const s = servers.pop();
      if (s) await new Promise<void>((r) => s.close(() => r()));
    }
  });

  async function startMockOpenCodeServer() {
    let sseRes: http.ServerResponse | null = null;
    const permissionReplies: Array<{ id: string; permId: string; response: string }> = [];

    const sendSse = (payload: unknown) => {
      if (sseRes && !sseRes.writableEnded) {
        sseRes.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    const server = http.createServer(async (req, res) => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const bodyText = Buffer.concat(chunks).toString("utf8");
      const body = bodyText ? (JSON.parse(bodyText) as Record<string, unknown>) : {};

      if (req.method === "GET" && url.pathname === "/event") {
        res.writeHead(200, {
          "content-type": "text/event-stream",
          "cache-control": "no-cache",
          connection: "keep-alive",
        });
        sseRes = res;
        sendSse({ type: "server.connected", properties: {} });
        return;
      }

      if (req.method === "GET" && url.pathname === "/provider") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            all: [
              {
                id: "anthropic",
                name: "Anthropic",
                env: ["ANTHROPIC_API_KEY"],
                models: {
                  "claude-sonnet-4": {
                    id: "claude-sonnet-4",
                    name: "Claude Sonnet 4",
                    release_date: "2025-05-01",
                    attachment: true,
                    reasoning: true,
                    temperature: true,
                    tool_call: true,
                    limit: { context: 200000, output: 16000 },
                  },
                },
              },
            ],
            default: { anthropic: "claude-sonnet-4" },
            connected: ["anthropic"],
          }),
        );
        return;
      }

      if (req.method === "POST" && url.pathname === "/session") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            id: "sess_1",
            projectID: "proj_1",
            directory: "/workspace",
            title: (body.title as string) || "New Session",
            version: "1",
            time: { created: 1000, updated: 1000 },
          }),
        );
        return;
      }

      if (req.method === "POST" && url.pathname === "/session/sess_1/prompt_async") {
        res.writeHead(204);
        res.end();
        setTimeout(() => {
          sendSse({
            type: "message.part.updated",
            properties: {
              part: {
                id: "part_1",
                sessionID: "sess_1",
                messageID: "msg_1",
                type: "text",
                text: "Hello world",
              },
              delta: "Hello world",
            },
          });
          sendSse({
            type: "message.part.updated",
            properties: {
              part: {
                id: "part_2",
                sessionID: "sess_1",
                messageID: "msg_1",
                type: "tool",
                callID: "call_1",
                tool: "edit",
                state: {
                  status: "completed",
                  input: { filePath: "src/app.ts" },
                  output: "Edited src/app.ts",
                  title: "edit",
                  metadata: {
                    diffs: [{ file: "src/app.ts", before: "a", after: "b" }],
                  },
                  time: { start: 1, end: 2 },
                },
              },
            },
          });
          sendSse({
            type: "permission.updated",
            properties: {
              id: "perm_1",
              type: "bash",
              sessionID: "sess_1",
              messageID: "msg_1",
              title: "Run npm test",
              metadata: { command: "npm test" },
              time: { created: 3 },
            },
          });
        }, 20);
        return;
      }

      const permMatch = /^\/session\/([^/]+)\/permissions\/([^/]+)$/.exec(url.pathname);
      if (req.method === "POST" && permMatch) {
        permissionReplies.push({
          id: permMatch[1]!,
          permId: permMatch[2]!,
          response: String(body.response),
        });
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify(true));
        return;
      }

      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    servers.push(server);
    const addr = server.address() as { port: number };
    return {
      url: `http://127.0.0.1:${addr.port}`,
      permissionReplies,
      sendSse,
    };
  }

  it("lists models, streams normalized text/tool events, and handles ask vs yolo permissions", async () => {
    const mock = await startMockOpenCodeServer();
    const adapter = new OpenCodeAdapter({ baseUrl: mock.url });
    const events: NormalizedAgentEvent[] = [];
    adapter.onEvent((ev) => events.push(ev));

    await adapter.start(process.cwd());

    const models = await adapter.listModels();
    expect(models).toEqual([
      {
        adapterId: "opencode",
        providerId: "anthropic",
        modelId: "claude-sonnet-4",
        displayName: "Anthropic / Claude Sonnet 4",
        contextLimit: 200000,
      },
    ]);

    const sess = await adapter.createSession({ title: "Fix bug" });
    expect(sess.id).toBe("sess_1");

    await adapter.sendPrompt({
      sessionId: "sess_1",
      text: "Check app.ts",
      attachments: [{ kind: "file", path: "src/app.ts" }],
    });

    await new Promise((r) => setTimeout(r, 150));

    expect(events.some((e) => e.topic === "agent.message.delta" && e.payload.delta === "Hello world")).toBe(true);
    expect(
      events.some(
        (e) =>
          e.topic === "agent.tool.updated" &&
          e.payload.part.toolName === "edit" &&
          e.payload.part.diffs?.[0]?.path === "src/app.ts",
      ),
    ).toBe(true);
    expect(
      events.some(
        (e) =>
          e.topic === "agent.permission.requested" &&
          e.payload.permissionId === "perm_1",
      ),
    ).toBe(true);

    // Test YOLO mode auto-approving permission.updated without prompting user
    adapter.setMode("yolo");
    mock.sendSse({
      type: "permission.updated",
      properties: {
        id: "perm_2",
        type: "bash",
        sessionID: "sess_1",
        messageID: "msg_1",
        title: "Run build",
        metadata: {},
        time: { created: 4 },
      },
    });
    await new Promise((r) => setTimeout(r, 80));
    expect(mock.permissionReplies).toContainEqual({
      id: "sess_1",
      permId: "perm_2",
      response: "always",
    });

    await adapter.stop();
  });
});
