/**
 * A tiny MCP server (stdio) that gives an agent one tool, `ask_user`.
 *
 * The agent starts this script itself. It cannot show UI, so each call is forwarded to the
 * Browcode daemon (see ask-user-bridge.ts), which asks the user and replies with their answers.
 * Only Node built-ins here, so it starts fast and stays independent of the rest of the daemon.
 */
import http from "node:http";
import readline from "node:readline";

const ENDPOINT = process.env.BROWCODE_ASK_URL ?? "";
const TOKEN = process.env.BROWCODE_ASK_TOKEN ?? "";

const TOOL = {
  name: "ask_user",
  description:
    "Ask the user one or more questions and wait for their answers. Use it when a decision depends on " +
    "the user's preference or the request is ambiguous and a wrong guess would waste work. Do not use it " +
    "for things you can find out by reading the code, or to ask permission to edit files or run commands " +
    "(that approval is handled separately). Put all related questions in one call. Each question can be " +
    "single-choice, multi-choice, free text or yes/no. Put your recommended option first and say why in its description.",
  inputSchema: {
    type: "object",
    properties: {
      title: { type: "string", description: "Optional heading shown above the questions." },
      questions: {
        type: "array",
        minItems: 1,
        maxItems: 6,
        items: {
          type: "object",
          properties: {
            question: { type: "string", description: "The question, written for the user." },
            header: { type: "string", description: "Short label, e.g. 'Database'." },
            type: {
              type: "string",
              enum: ["single", "multi", "text", "confirm"],
              description:
                "single: pick one option. multi: pick any number. text: free text answer. confirm: yes or no. Defaults to single when options are given, otherwise text.",
            },
            options: {
              type: "array",
              maxItems: 12,
              description: "Choices for single and multi questions.",
              items: {
                type: "object",
                properties: {
                  label: { type: "string", description: "What the user sees." },
                  description: { type: "string", description: "One line explaining the choice." },
                  value: { type: "string", description: "What you get back. Defaults to the label." },
                },
                required: ["label"],
              },
            },
            allow_other: {
              type: "boolean",
              description: "Let the user type their own answer besides the options (single and multi).",
            },
            placeholder: { type: "string", description: "Hint for the text box." },
            default: {
              description: "Option value(s) or text to start with.",
              anyOf: [{ type: "string" }, { type: "array", items: { type: "string" } }],
            },
            required: { type: "boolean", description: "Defaults to true. False lets the user skip it." },
          },
          required: ["question"],
        },
      },
    },
    required: ["questions"],
  },
};

type Json = Record<string, unknown>;
type Id = string | number | null;

function send(message: Json): void {
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
}

function ask(args: unknown): Promise<{ text: string; isError: boolean }> {
  return new Promise((resolve) => {
    if (!ENDPOINT) return resolve({ text: "ask_user is not connected to Browcode.", isError: true });
    const body = JSON.stringify(args ?? {});
    const req = http.request(
      ENDPOINT,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "content-length": Buffer.byteLength(body),
          authorization: `Bearer ${TOKEN}`,
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => {
          let parsed: { text?: string; error?: string } = {};
          try {
            parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
          } catch {
            // fall through to the generic error below
          }
          if (res.statusCode === 200 && parsed.text) return resolve({ text: parsed.text, isError: false });
          resolve({ text: parsed.error ?? `Browcode could not ask the user (HTTP ${res.statusCode}).`, isError: true });
        });
      },
    );
    req.on("error", (err) => resolve({ text: `Could not reach Browcode: ${err.message}`, isError: true }));
    req.end(body);
  });
}

async function handle(msg: Json): Promise<void> {
  const id = msg.id as Id | undefined;
  const method = msg.method;
  if (typeof method !== "string") return;
  // Notifications have no id and get no reply.
  if (id === undefined) return;

  switch (method) {
    case "initialize": {
      const params = (msg.params ?? {}) as { protocolVersion?: string };
      return send({
        id,
        result: {
          protocolVersion: params.protocolVersion ?? "2024-11-05",
          capabilities: { tools: {} },
          serverInfo: { name: "browcode", version: "0.1.0" },
        },
      });
    }
    case "ping":
      return send({ id, result: {} });
    case "tools/list":
      return send({ id, result: { tools: [TOOL] } });
    case "tools/call": {
      const params = (msg.params ?? {}) as { name?: string; arguments?: unknown };
      if (params.name !== TOOL.name) {
        return send({ id, error: { code: -32602, message: `Unknown tool: ${params.name}` } });
      }
      const res = await ask(params.arguments);
      return send({ id, result: { content: [{ type: "text", text: res.text }], isError: res.isError } });
    }
    default:
      return send({ id, error: { code: -32601, message: `Method not found: ${method}` } });
  }
}

const lines = readline.createInterface({ input: process.stdin });
lines.on("line", (line) => {
  if (!line.trim()) return;
  let msg: Json;
  try {
    msg = JSON.parse(line) as Json;
  } catch {
    return;
  }
  void handle(msg);
});
// The agent closing our stdin means it is done with us.
lines.on("close", () => process.exit(0));
