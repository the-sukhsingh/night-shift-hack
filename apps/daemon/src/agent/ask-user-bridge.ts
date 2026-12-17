import { randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AgentQuestionSchema, type AgentQuestion, type AgentQuestionAnswers } from "@nightshift/protocol";

/** What the agent asked, after checking and filling in defaults. */
export interface AskUserRequest {
  title?: string;
  questions: AgentQuestion[];
}

/** Resolves with the user's answers, or null when they dismissed the questions. */
export type AskUserHandler = (req: AskUserRequest, signal: AbortSignal) => Promise<AgentQuestionAnswers | null>;

export interface AskUserEndpoint {
  url: string;
  token: string;
}

const MAX_QUESTIONS = 6;
const MAX_OPTIONS = 12;
const MAX_BODY_BYTES = 256 * 1024;

/**
 * A small HTTP server on 127.0.0.1 that the ask_user MCP script (ask-user-mcp.ts) calls.
 *
 * The agent runs the script as an MCP server, so every agent that supports MCP gets the tool.
 * The script cannot show UI itself; it forwards each call here, and the daemon puts the
 * questions in front of the user. The request stays open until they answer.
 */
export class AskUserBridge {
  private server: http.Server | null = null;
  private starting: Promise<http.Server> | null = null;
  private readonly token = randomBytes(24).toString("hex");
  private readonly handlers = new Map<string, AskUserHandler>();

  async register(bridgeId: string, handler: AskUserHandler): Promise<AskUserEndpoint> {
    const server = await this.ensureServer();
    this.handlers.set(bridgeId, handler);
    const { port } = server.address() as AddressInfo;
    return { url: `http://127.0.0.1:${port}/ask/${encodeURIComponent(bridgeId)}`, token: this.token };
  }

  unregister(bridgeId: string): void {
    this.handlers.delete(bridgeId);
  }

  async close(): Promise<void> {
    this.handlers.clear();
    const server = this.server ?? (await this.starting?.catch(() => null)) ?? null;
    this.server = null;
    this.starting = null;
    if (!server) return;
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  private ensureServer(): Promise<http.Server> {
    if (this.server) return Promise.resolve(this.server);
    if (!this.starting) {
      this.starting = new Promise<http.Server>((resolve, reject) => {
        const server = http.createServer((req, res) => void this.handle(req, res));
        server.once("error", reject);
        server.listen(0, "127.0.0.1", () => {
          this.server = server;
          resolve(server);
        });
      }).finally(() => {
        this.starting = null;
      });
    }
    return this.starting;
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const reply = (status: number, body: unknown) => {
      if (res.headersSent) return;
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };

    const match = /^\/ask\/([^/?]+)$/.exec(req.url ?? "");
    if (req.method !== "POST" || !match) return reply(404, { error: "Not found" });
    if (!tokenMatches(req.headers.authorization, this.token)) return reply(401, { error: "Unauthorized" });
    const handler = this.handlers.get(decodeURIComponent(match[1]!));
    if (!handler) return reply(404, { error: "This chat is no longer open." });

    let parsed: AskUserRequest;
    try {
      parsed = normalizeAskUser(JSON.parse(await readBody(req)));
    } catch (err) {
      return reply(400, { error: err instanceof Error ? err.message : "Invalid request" });
    }

    // The script hangs up when the agent cancels the tool call; stop waiting for the user then.
    const abort = new AbortController();
    res.on("close", () => {
      if (!res.writableEnded) abort.abort();
    });
    const answers = await handler(parsed, abort.signal).catch(() => null);
    reply(200, { text: describeAnswers(parsed.questions, answers) });
  }
}

function tokenMatches(header: string | undefined, token: string): boolean {
  const given = Buffer.from((header ?? "").replace(/^Bearer\s+/i, ""));
  const want = Buffer.from(token);
  return given.length === want.length && timingSafeEqual(given, want);
}

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error("Request too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

/* ------------------------------------------------------------------ */
/* Tool arguments -> questions                                          */
/* ------------------------------------------------------------------ */

function str(v: unknown): string | undefined {
  return typeof v === "string" && v.trim() ? v.trim() : undefined;
}

/**
 * Models are loose with this schema: options arrive as bare strings, `type` is often left out,
 * and keys vary. Accept all of that, then validate against the strict protocol schema.
 */
export function normalizeAskUser(raw: unknown): AskUserRequest {
  const root = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const list = Array.isArray(root.questions) ? root.questions : [];
  if (list.length === 0) throw new Error("Provide at least one question in `questions`.");
  if (list.length > MAX_QUESTIONS) throw new Error(`Ask at most ${MAX_QUESTIONS} questions at a time.`);

  const questions = list.map((item, i): AgentQuestion => {
    const q = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
    const prompt = str(q.question) ?? str(q.prompt);
    if (!prompt) throw new Error(`Question ${i + 1} needs a \`question\` text.`);

    const options = (Array.isArray(q.options) ? q.options : []).flatMap((o) => {
      if (typeof o === "string") return o.trim() ? [{ value: o.trim(), label: o.trim() }] : [];
      if (o && typeof o === "object") {
        const opt = o as Record<string, unknown>;
        const label = str(opt.label) ?? str(opt.value);
        if (!label) return [];
        return [{ value: str(opt.value) ?? label, label, description: str(opt.description) }];
      }
      return [];
    });
    if (options.length > MAX_OPTIONS) throw new Error(`Question ${i + 1} has more than ${MAX_OPTIONS} options.`);

    const declared = str(q.type);
    const type =
      declared === "single" || declared === "multi" || declared === "text" || declared === "confirm"
        ? declared
        : options.length > 0
          ? "single"
          : "text";
    if ((type === "single" || type === "multi") && options.length < 2 && q.allow_other !== true) {
      throw new Error(`Question ${i + 1} is a ${type}-choice question and needs at least two \`options\`.`);
    }

    const def = Array.isArray(q.default) ? q.default.filter((v) => typeof v === "string") : str(q.default);
    return AgentQuestionSchema.parse({
      id: `q${i + 1}`,
      prompt,
      header: str(q.header),
      type,
      options:
        type === "confirm"
          ? [
              { value: "yes", label: "Yes" },
              { value: "no", label: "No" },
            ]
          : type === "text"
            ? []
            : options,
      allowOther: q.allow_other === true && (type === "single" || type === "multi"),
      placeholder: str(q.placeholder),
      defaultValue: Array.isArray(def) ? def : def ? [def] : undefined,
      required: q.required !== false,
    });
  });

  return { title: str(root.title), questions };
}

/** The tool result the agent reads. */
export function describeAnswers(questions: AgentQuestion[], answers: AgentQuestionAnswers | null): string {
  if (!answers) {
    return "The user dismissed the questions without answering. Continue with your best judgment, or explain what you still need.";
  }
  const lines = questions.map((q) => {
    const given = answers[q.id] ?? [];
    const text =
      given.length === 0
        ? "(no answer)"
        : given
            .map((v) => {
              const opt = q.options.find((o) => o.value === v);
              if (!opt) return q.type === "text" ? v : `${v} (typed by the user)`;
              return opt.label === opt.value ? opt.label : `${opt.label} [${opt.value}]`;
            })
            .join("; ");
    return `- ${q.header ? `${q.header}: ` : ""}${q.prompt}\n  Answer: ${text}`;
  });
  return `The user answered:\n${lines.join("\n")}`;
}

/* ------------------------------------------------------------------ */
/* The MCP script                                                       */
/* ------------------------------------------------------------------ */

/** How to start ask-user-mcp: the built script, or the TypeScript source when running under tsx. */
export function askUserServerCommand(): { command: string; args: string[] } {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const built = path.join(here, "ask-user-mcp.js");
  if (existsSync(built)) return { command: process.execPath, args: [built] };
  const args = [path.join(here, "ask-user-mcp.ts")];
  try {
    args.unshift("--import", import.meta.resolve("tsx"));
  } catch {
    // tsx is not resolvable here; the script then needs a runtime that runs TypeScript itself
  }
  return { command: process.execPath, args };
}
