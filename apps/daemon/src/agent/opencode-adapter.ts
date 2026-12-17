import { existsSync } from "node:fs";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import type {
  AgentCapabilities,
  AgentContextAttachment,
  AgentMessage,
  AgentMessagePart,
  AgentMode,
  AgentModelInfo,
  AgentPromptSendParams,
  AgentProviderInfo,
  AgentSessionSummary,
  AgentToolCallPart,
  AgentToolDiff,
} from "@nightshift/protocol";
import {
  createOpencodeClient,
  type Event,
  type FilePartInput,
  type Message,
  type OpencodeClient,
  type Part,
  type Session,
  type TextPartInput,
  type ToolPart,
} from "@opencode-ai/sdk";
import { DaemonServiceError } from "../fs-service.js";
import { killTree, needsShell, quoteForShell } from "./process-utils.js";
import type { AgentAdapter, NormalizedAgentEvent } from "./types.js";

const execFileAsync = promisify(execFile);

export interface OpenCodeAdapterOptions {
  /** Connect to an existing OpenCode server instead of spawning `opencode serve`. */
  baseUrl?: string;
  /** OpenCode executable. Defaults to $BROWCODE_OPENCODE_BIN, then the bundled `opencode-ai` binary, then PATH. */
  command?: string;
  /** Max time to wait for `opencode serve` to report its URL. Default 30000. */
  startTimeoutMs?: number;
}

/** The bundled SDK speaks the OpenCode v1 REST API; v2+ CLIs serve a different API. */
const SUPPORTED_MAJOR = 1;

/**
 * Locate the OpenCode binary shipped by the pinned `opencode-ai` dependency, so the
 * daemon does not depend on whatever `opencode` happens to be first on PATH.
 */
function resolveBundledOpenCode(): string | null {
  try {
    const req = createRequire(import.meta.url);
    const fromPkg = createRequire(req.resolve("opencode-ai/package.json"));
    const platform = process.platform === "win32" ? "windows" : process.platform;
    const exe = process.platform === "win32" ? "opencode.exe" : "opencode";
    for (const suffix of ["", "-baseline"]) {
      try {
        const pkg = fromPkg.resolve(`opencode-${platform}-${process.arch}${suffix}/package.json`);
        const bin = path.join(path.dirname(pkg), "bin", exe);
        if (existsSync(bin)) return bin;
      } catch {
        // try next variant
      }
    }
  } catch {
    // opencode-ai not installed
  }
  return null;
}

function parseMajor(version: string): number | null {
  const m = version.match(/(\d+)\.\d+\.\d+/);
  return m ? Number(m[1]) : null;
}

function spawnOpenCodeServer(
  command: string,
  timeoutMs: number,
): Promise<{ url: string; close(): void }> {
  return new Promise((resolve, reject) => {
    const proc: ChildProcess = spawn(
      quoteForShell(command),
      ["serve", "--hostname=127.0.0.1", "--port=0"],
      { shell: needsShell(command), windowsHide: true, env: process.env },
    );
    let output = "";
    let settled = false;
    const kill = () => {
      try {
        killTree(proc);
      } catch {
        // already exited
      }
    };
    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      kill();
      reject(err);
    };
    const timer = setTimeout(
      () =>
        fail(
          new Error(
            `Timeout waiting for OpenCode server to start after ${timeoutMs}ms.` +
              (output.trim() ? `\nServer output: ${output.trim()}` : ""),
          ),
        ),
      timeoutMs,
    );
    const onData = (chunk: Buffer) => {
      output += chunk.toString();
      if (settled) return;
      const match = output.match(/listening on\s+(https?:\/\/[^\s]+)/);
      if (match) {
        settled = true;
        clearTimeout(timer);
        resolve({ url: match[1]!, close: kill });
      }
    };
    proc.stdout?.on("data", onData);
    proc.stderr?.on("data", onData);
    proc.on("error", fail);
    proc.on("exit", (code) =>
      fail(new Error(`OpenCode server exited with code ${code}\nServer output: ${output.trim()}`)),
    );
  });
}

/**
 * AgentAdapter backed by OpenCode's HTTP + SSE server (`opencode serve` / `@opencode-ai/sdk`).
 */
export class OpenCodeAdapter implements AgentAdapter {
  readonly id = "opencode";
  readonly displayName = "OpenCode";
  readonly capabilities: AgentCapabilities = {
    structuredEvents: true,
    streamingDeltas: true,
    toolApprovals: true,
    diffPreview: true,
    modelSelection: true,
    imageAttachments: true,
    ptyFallback: false,
    checkpoints: true,
  };

  private readonly listeners = new Set<(event: NormalizedAgentEvent) => void>();
  private workspaceRoot = "";
  private mode: AgentMode = "ask";
  private client: OpencodeClient | null = null;
  private serverHandle: { url: string; close(): void } | null = null;
  private sseAbort: AbortController | null = null;
  private readonly sessionStatuses = new Map<
    string,
    "idle" | "running" | "waiting_permission" | "error"
  >();
  private readonly messageRoles = new Map<string, "user" | "assistant" | "system">();
  private readonly lastPartText = new Map<string, string>();

  constructor(private readonly options: OpenCodeAdapterOptions = {}) {}

  private command(): string {
    return (
      this.options.command ??
      process.env.BROWCODE_OPENCODE_BIN ??
      resolveBundledOpenCode() ??
      "opencode"
    );
  }

  async healthCheck(): Promise<{ available: boolean; version?: string; reason?: string }> {
    if (this.options.baseUrl) {
      return { available: true, version: "external" };
    }
    try {
      const { stdout } = await execFileAsync(quoteForShell(this.command()), ["--version"], {
        shell: needsShell(this.command()),
      });
      const version = stdout.trim();
      const major = parseMajor(version);
      if (major !== null && major !== SUPPORTED_MAJOR) {
        return {
          available: false,
          version,
          reason: `OpenCode ${version} is not supported (needs ${SUPPORTED_MAJOR}.x). Run "pnpm install" to get the bundled 1.x CLI, or set BROWCODE_OPENCODE_BIN to a 1.x binary.`,
        };
      }
      return { available: true, version };
    } catch (err) {
      return {
        available: false,
        reason: err instanceof Error ? err.message : "opencode CLI not found in PATH",
      };
    }
  }

  async start(workspaceRoot: string): Promise<void> {
    await this.stop();
    this.workspaceRoot = path.resolve(workspaceRoot);

    let baseUrl = this.options.baseUrl;
    if (!baseUrl) {
      const server = await spawnOpenCodeServer(
        this.command(),
        this.options.startTimeoutMs ?? 30_000,
      );
      this.serverHandle = server;
      baseUrl = server.url;
    }

    this.client = createOpencodeClient({
      baseUrl,
      directory: this.workspaceRoot,
    });

    this.startEventStream();
  }

  async stop(): Promise<void> {
    if (this.sseAbort) {
      this.sseAbort.abort();
      this.sseAbort = null;
    }
    if (this.serverHandle) {
      try {
        this.serverHandle.close();
      } catch {
        // Ignore shutdown errors
      }
      this.serverHandle = null;
    }
    this.client = null;
    this.sessionStatuses.clear();
    this.messageRoles.clear();
    this.lastPartText.clear();
  }

  getMode(): AgentMode {
    return this.mode;
  }

  setMode(mode: AgentMode): void {
    this.mode = mode;
    this.emit({
      topic: "agent.mode.changed",
      payload: { adapterId: this.id, mode },
    });
  }

  onEvent(listener: (event: NormalizedAgentEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /* ---------------------------------------------------------------- */
  /* Providers: which model services OpenCode can use                  */
  /* ---------------------------------------------------------------- */

  async listProviders(): Promise<AgentProviderInfo[]> {
    const client = this.requireClient();
    const query = { directory: this.workspaceRoot };
    const [list, auth] = await Promise.all([client.provider.list({ query }), client.provider.auth({ query })]);
    const connected = new Set(list.data?.connected ?? []);
    const methods = auth.data ?? {};
    return (list.data?.all ?? []).map((p) => ({
      id: p.id,
      name: p.name,
      connected: connected.has(p.id),
      ...(connected.has(p.id) ? { source: (p.env ?? []).some((n) => !!process.env[n]) ? "env" : "saved" } : {}),
      env: p.env ?? [],
      methods: (methods[p.id] ?? []).map((m, index) => ({ index, type: m.type, label: m.label })),
      modelCount: Object.keys(p.models ?? {}).length,
    }));
  }

  private assertIdle(): void {
    for (const status of this.sessionStatuses.values()) {
      if (status === "running" || status === "waiting_permission") {
        throw new DaemonServiceError("AGENT_BUSY", "Stop the running chat before changing providers.");
      }
    }
  }

  /** OpenCode reads its providers when it loads the project, so reload it after a credential changes. */
  private async reloadProviders(): Promise<void> {
    const client = this.requireClient();
    await client.instance.dispose({ query: { directory: this.workspaceRoot } }).catch(() => {});
  }

  async connectProviderKey(providerId: string, apiKey: string): Promise<AgentProviderInfo> {
    const client = this.requireClient();
    this.assertIdle();
    const res = await client.auth.set({
      path: { id: providerId },
      query: { directory: this.workspaceRoot },
      body: { type: "api", key: apiKey },
    });
    if (res.error) throw new DaemonServiceError("AGENT_ERROR", "OpenCode did not accept that key.");
    await this.reloadProviders();
    const found = (await this.listProviders()).find((p) => p.id === providerId);
    if (!found) throw new DaemonServiceError("ENOENT", `Unknown provider: ${providerId}`);
    return found;
  }

  async startProviderOAuth(
    providerId: string,
    method: number,
  ): Promise<{ url: string; instructions: string; mode: "auto" | "code" }> {
    const client = this.requireClient();
    this.assertIdle();
    const query = { directory: this.workspaceRoot };
    const res = await client.provider.oauth.authorize({ path: { id: providerId }, query, body: { method } });
    if (!res.data) throw new DaemonServiceError("AGENT_ERROR", "OpenCode could not start that sign-in.");
    const { url, instructions, method: mode } = res.data;
    if (mode === "auto") {
      // The sign-in finishes on its own once the user is done in their browser, so wait for it here.
      void client.provider.oauth
        .callback({ path: { id: providerId }, query, body: { method } })
        .then(async (done) => {
          if (done.error) throw new Error("The sign-in did not finish.");
          await this.reloadProviders();
          this.emit({ topic: "agent.providers.changed", payload: { adapterId: this.id, providerId, ok: true } });
        })
        .catch((err) => {
          this.emit({
            topic: "agent.providers.changed",
            payload: {
              adapterId: this.id,
              providerId,
              ok: false,
              error: err instanceof Error ? err.message : "The sign-in did not finish.",
            },
          });
        });
    }
    return { url, instructions, mode };
  }

  async submitProviderOAuth(providerId: string, method: number, code: string): Promise<void> {
    const client = this.requireClient();
    const res = await client.provider.oauth.callback({
      path: { id: providerId },
      query: { directory: this.workspaceRoot },
      body: { method, code },
    });
    if (res.error) throw new DaemonServiceError("AGENT_ERROR", "That code was not accepted. Try signing in again.");
    await this.reloadProviders();
    this.emit({ topic: "agent.providers.changed", payload: { adapterId: this.id, providerId, ok: true } });
  }

  async listModels(): Promise<AgentModelInfo[]> {
    const client = this.requireClient();
    const res = await client.provider.list({ query: { directory: this.workspaceRoot } });
    const data = res.data;
    if (!data) return [];

    const connected = new Set(data.connected ?? []);
    const models: AgentModelInfo[] = [];

    for (const provider of data.all ?? []) {
      if (connected.size > 0 && !connected.has(provider.id)) continue;
      for (const model of Object.values(provider.models ?? {})) {
        models.push({
          adapterId: this.id,
          providerId: provider.id,
          modelId: model.id,
          displayName: `${provider.name} / ${model.name}`,
          contextLimit: model.limit?.context || undefined,
          efforts: modelVariants(model),
        });
      }
    }
    return models;
  }

  async listSessions(): Promise<AgentSessionSummary[]> {
    const client = this.requireClient();
    const res = await client.session.list({ query: { directory: this.workspaceRoot } });
    return (res.data ?? []).map((s) => this.mapSession(s));
  }

  async createSession(opts?: { title?: string }): Promise<AgentSessionSummary> {
    const client = this.requireClient();
    const res = await client.session.create({
      query: { directory: this.workspaceRoot },
      body: opts?.title ? { title: opts.title } : {},
    });
    if (!res.data) {
      throw new DaemonServiceError("AGENT_ERROR", "OpenCode failed to create session");
    }
    const mapped = this.mapSession(res.data);
    this.emit({ topic: "agent.session.updated", payload: mapped });
    return mapped;
  }

  async getSessionHistory(sessionId: string): Promise<{
    session: AgentSessionSummary;
    messages: AgentMessage[];
  }> {
    const client = this.requireClient();
    const [sessionRes, messagesRes] = await Promise.all([
      client.session.get({
        path: { id: sessionId },
        query: { directory: this.workspaceRoot },
      }),
      client.session.messages({
        path: { id: sessionId },
        query: { directory: this.workspaceRoot },
      }),
    ]);

    if (!sessionRes.data) {
      throw new DaemonServiceError("ENOENT", `Session not found: ${sessionId}`);
    }

    const messages: AgentMessage[] = (messagesRes.data ?? []).map((entry) => {
      this.messageRoles.set(entry.info.id, entry.info.role);
      return {
        id: entry.info.id,
        sessionId: entry.info.sessionID,
        role: entry.info.role,
        createdAt: entry.info.time.created,
        attachments: entry.info.role === "user" ? this.attachmentsOf(entry.parts) : undefined,
        ...messageMeta(entry.info),
        parts: entry.parts
          .map((p) => this.mapPart(p))
          .filter((p): p is AgentMessagePart => p !== null),
      };
    });

    return {
      session: this.mapSession(sessionRes.data),
      messages,
    };
  }

  async deleteSession(sessionId: string): Promise<void> {
    const client = this.requireClient();
    await client.session.delete({
      path: { id: sessionId },
      query: { directory: this.workspaceRoot },
    });
    this.sessionStatuses.delete(sessionId);
  }

  async renameSession(sessionId: string, title: string): Promise<AgentSessionSummary> {
    const client = this.requireClient();
    const res = await client.session.update({
      path: { id: sessionId },
      query: { directory: this.workspaceRoot },
      body: { title },
    });
    if (!res.data) {
      throw new DaemonServiceError("AGENT_ERROR", "OpenCode failed to rename the session");
    }
    const mapped = this.mapSession(res.data);
    this.emit({ topic: "agent.session.updated", payload: mapped });
    return mapped;
  }

  async revertSession(sessionId: string, messageId: string): Promise<AgentSessionSummary> {
    const client = this.requireClient();
    const res = await client.session.revert({
      path: { id: sessionId },
      query: { directory: this.workspaceRoot },
      body: { messageID: messageId },
    });
    if (!res.data) {
      throw new DaemonServiceError("AGENT_ERROR", "OpenCode failed to restore the checkpoint");
    }
    const mapped = this.mapSession(res.data);
    this.emit({ topic: "agent.session.updated", payload: mapped });
    return mapped;
  }

  async unrevertSession(sessionId: string): Promise<AgentSessionSummary> {
    const client = this.requireClient();
    const res = await client.session.unrevert({
      path: { id: sessionId },
      query: { directory: this.workspaceRoot },
    });
    if (!res.data) {
      throw new DaemonServiceError("AGENT_ERROR", "OpenCode failed to undo the restore");
    }
    const mapped = this.mapSession(res.data);
    this.emit({ topic: "agent.session.updated", payload: mapped });
    return mapped;
  }

  async sendPrompt(input: Omit<AgentPromptSendParams, "adapterId">): Promise<void> {
    const client = this.requireClient();
    const parts: Array<TextPartInput | FilePartInput> = [];

    const contextSections: string[] = [];
    for (const att of input.attachments) {
      if (att.kind === "file") {
        const abs = path.resolve(this.workspaceRoot, att.path);
        parts.push({
          type: "file",
          mime: "text/plain",
          filename: path.basename(att.path),
          url: pathToFileURL(abs).href,
        });
      } else if (att.kind === "folder") {
        contextSections.push(`Attached folder: \`${att.path}\``);
      } else if (att.kind === "selection") {
        contextSections.push(
          `Selected code in \`${att.path}\` (lines ${att.startLine}-${att.endLine}):\n\`\`\`\n${att.text}\n\`\`\``,
        );
      } else if (att.kind === "image") {
        parts.push({
          type: "file",
          mime: att.mimeType,
          filename: att.filename,
          url: `data:${att.mimeType};base64,${att.dataBase64}`,
        });
      }
    }

    const combinedText =
      contextSections.length > 0
        ? `${contextSections.join("\n\n")}\n\n${input.text}`
        : input.text;

    if (combinedText.trim().length > 0 || parts.length === 0) {
      parts.unshift({ type: "text", text: combinedText });
    }

    this.setSessionStatus(input.sessionId, "running");

    await client.session.promptAsync({
      path: { id: input.sessionId },
      query: { directory: this.workspaceRoot },
      body: {
        ...(input.model
          ? { model: { providerID: input.model.providerId, modelID: input.model.modelId } }
          : {}),
        // OpenCode 1.x accepts a model variant (its reasoning effort); the v1 SDK types predate it.
        ...(input.effort ? ({ variant: input.effort } as Record<string, unknown>) : {}),
        parts,
      },
    });
  }

  async abort(sessionId: string): Promise<void> {
    const client = this.requireClient();
    await client.session.abort({
      path: { id: sessionId },
      query: { directory: this.workspaceRoot },
    });
    this.setSessionStatus(sessionId, "idle");
  }

  async respondPermission(req: {
    sessionId: string;
    permissionId: string;
    decision: "once" | "always" | "reject";
  }): Promise<void> {
    const client = this.requireClient();
    await client.postSessionIdPermissionsPermissionId({
      path: { id: req.sessionId, permissionID: req.permissionId },
      query: { directory: this.workspaceRoot },
      body: { response: req.decision },
    });
    this.setSessionStatus(req.sessionId, "running");
  }

  private startEventStream(): void {
    const client = this.client;
    if (!client) return;

    const abort = new AbortController();
    this.sseAbort = abort;

    void (async () => {
      while (!abort.signal.aborted && this.client === client) {
        try {
          const sse = await client.event.subscribe({
            query: { directory: this.workspaceRoot },
            signal: abort.signal,
          });
          for await (const rawEvent of sse.stream) {
            if (abort.signal.aborted) break;
            this.handleOpenCodeEvent(rawEvent as Event);
          }
        } catch {
          if (abort.signal.aborted) break;
          await new Promise((r) => setTimeout(r, 1000));
        }
      }
    })();
  }

  private handleOpenCodeEvent(event: Event): void {
    switch (event.type) {
      case "session.created":
      case "session.updated":
        this.emit({
          topic: "agent.session.updated",
          payload: this.mapSession(event.properties.info),
        });
        break;

      case "session.status": {
        const status = event.properties.status.type === "idle" ? "idle" : "running";
        this.setSessionStatus(event.properties.sessionID, status);
        break;
      }

      case "session.idle":
        this.setSessionStatus(event.properties.sessionID, "idle");
        break;

      case "session.error": {
        const sid = event.properties.sessionID ?? "";
        if (sid) {
          this.sessionStatuses.set(sid, "error");
          this.emit({
            topic: "agent.status",
            payload: {
              adapterId: this.id,
              sessionId: sid,
              status: "error",
              error: JSON.stringify(event.properties.error ?? "Unknown error"),
            },
          });
        }
        break;
      }

      case "message.updated": {
        const info: Message = event.properties.info;
        this.messageRoles.set(info.id, info.role);
        this.emit({
          topic: "agent.message.updated",
          payload: {
            adapterId: this.id,
            sessionId: info.sessionID,
            messageId: info.id,
            role: info.role,
            createdAt: info.time.created,
            ...messageMeta(info),
          },
        });
        break;
      }

      case "message.part.updated": {
        const { part, delta } = event.properties;
        if (part.type === "text" || part.type === "reasoning") {
          const prev = this.lastPartText.get(part.id) ?? "";
          const computedDelta =
            delta !== undefined
              ? delta
              : part.text.startsWith(prev)
                ? part.text.slice(prev.length)
                : part.text;
          this.lastPartText.set(part.id, part.text);

          this.emit({
            topic: "agent.message.delta",
            payload: {
              adapterId: this.id,
              sessionId: part.sessionID,
              messageId: part.messageID,
              role: this.messageRoles.get(part.messageID) ?? "assistant",
              partId: part.id,
              partType: part.type,
              delta: computedDelta,
              fullText: part.text,
            },
          });
        } else if (part.type === "tool") {
          this.emit({
            topic: "agent.tool.updated",
            payload: {
              adapterId: this.id,
              sessionId: part.sessionID,
              messageId: part.messageID,
              part: this.mapToolPart(part),
            },
          });
        }
        break;
      }

      case "permission.updated": {
        const perm = event.properties;
        if (this.mode === "yolo") {
          void this.respondPermission({
            sessionId: perm.sessionID,
            permissionId: perm.id,
            decision: "always",
          }).catch(() => {});
          break;
        }
        this.setSessionStatus(perm.sessionID, "waiting_permission");
        this.emit({
          topic: "agent.permission.requested",
          payload: {
            sessionId: perm.sessionID,
            permissionId: perm.id,
            adapterId: this.id,
            title: perm.title,
            toolName: perm.type,
            pattern: perm.pattern,
            metadata: perm.metadata,
          },
        });
        break;
      }

      default:
        break;
    }
  }

  private mapSession(session: Session): AgentSessionSummary {
    return {
      id: session.id,
      adapterId: this.id,
      title: session.title || "Untitled session",
      createdAt: session.time.created,
      updatedAt: session.time.updated,
      status: this.sessionStatuses.get(session.id) ?? "idle",
      revertMessageId: session.revert?.messageID,
    };
  }

  /** The files a user attached to a prompt, recovered from OpenCode's file parts for display. */
  private attachmentsOf(parts: Part[]): AgentContextAttachment[] | undefined {
    const out: AgentContextAttachment[] = [];
    for (const p of parts) {
      if (p.type !== "file") continue;
      if (p.mime.startsWith("image/") && p.url.startsWith("data:")) {
        const dataBase64 = p.url.slice(p.url.indexOf(",") + 1);
        if (dataBase64) out.push({ kind: "image", filename: p.filename ?? "image", mimeType: p.mime, dataBase64 });
      } else if (p.url.startsWith("file:")) {
        let label = p.filename ?? "file";
        try {
          const rel = path.relative(this.workspaceRoot, fileURLToPath(p.url));
          if (!rel.startsWith("..")) label = rel.split(path.sep).join("/");
        } catch {
          // Keep the filename OpenCode recorded.
        }
        out.push({ kind: "file", path: label });
      }
    }
    return out.length > 0 ? out : undefined;
  }

  private mapPart(part: Part): AgentMessagePart | null {
    if (part.type === "text") {
      return { partType: "text", partId: part.id, text: part.text };
    }
    if (part.type === "reasoning") {
      return { partType: "reasoning", partId: part.id, text: part.text };
    }
    if (part.type === "tool") {
      return this.mapToolPart(part);
    }
    return null;
  }

  private mapToolPart(part: ToolPart): AgentToolCallPart {
    const state = part.state;
    const diffs = extractToolDiffs(part);
    const filePaths = extractToolFilePaths(part, diffs);

    return {
      partType: "tool",
      callId: part.callID || part.id,
      toolName: part.tool,
      status: state.status,
      input: state.input,
      output: state.status === "completed" ? state.output : undefined,
      error: state.status === "error" ? state.error : undefined,
      diffs: diffs.length > 0 ? diffs : undefined,
      filePaths: filePaths.length > 0 ? filePaths : undefined,
      ...extractToolExtras(part),
    };
  }

  private setSessionStatus(
    sessionId: string,
    status: "idle" | "running" | "waiting_permission" | "error",
  ): void {
    this.sessionStatuses.set(sessionId, status);
    this.emit({
      topic: "agent.status",
      payload: { adapterId: this.id, sessionId, status },
    });
  }

  private emit(event: NormalizedAgentEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }

  private requireClient(): OpencodeClient {
    if (!this.client) {
      throw new DaemonServiceError("AGENT_UNAVAILABLE", "OpenCode adapter has not been started");
    }
    return this.client;
  }
}

/** The model's reasoning variants (OpenCode 1.x reports them per model; older servers omit them). */
function modelVariants(model: unknown): string[] | undefined {
  const variants = (model as { variants?: Record<string, { disabled?: boolean } | undefined> }).variants;
  if (!variants || typeof variants !== "object") return undefined;
  const ids = Object.entries(variants)
    .filter(([, v]) => !v?.disabled)
    .map(([id]) => id);
  return ids.length > 0 ? ids : undefined;
}

function messageMeta(info: Message): Pick<AgentMessage, "usage" | "providerId" | "modelId"> {
  if (info.role !== "assistant") return {};
  const t = info.tokens;
  return {
    providerId: info.providerID,
    modelId: info.modelID,
    usage: t
      ? {
          input: t.input,
          output: t.output,
          reasoning: t.reasoning,
          cacheRead: t.cache?.read ?? 0,
          cacheWrite: t.cache?.write ?? 0,
          cost: info.cost,
        }
      : undefined,
  };
}

const TOOL_STATUSES = new Set(["pending", "running", "completed", "error"]);

function extractToolExtras(
  part: ToolPart,
): Pick<AgentToolCallPart, "title" | "exitCode" | "subtasks"> {
  const state = part.state;
  const title = state.status === "completed" || state.status === "running" ? state.title : undefined;
  const metadata = state.status !== "pending" ? state.metadata : undefined;

  const exit = metadata?.exit ?? metadata?.exitCode;
  const exitCode = typeof exit === "number" ? exit : undefined;

  let subtasks: AgentToolCallPart["subtasks"];
  if (Array.isArray(metadata?.summary)) {
    subtasks = [];
    for (const item of metadata.summary as unknown[]) {
      if (!item || typeof item !== "object") continue;
      const rec = item as { tool?: unknown; state?: { status?: unknown; title?: unknown } };
      if (typeof rec.tool !== "string") continue;
      const status = typeof rec.state?.status === "string" && TOOL_STATUSES.has(rec.state.status)
        ? (rec.state.status as "pending" | "running" | "completed" | "error")
        : "completed";
      subtasks.push({
        tool: rec.tool,
        title: typeof rec.state?.title === "string" ? rec.state.title : undefined,
        status,
      });
    }
  }

  return {
    ...(title ? { title } : {}),
    ...(exitCode !== undefined ? { exitCode } : {}),
    ...(subtasks && subtasks.length > 0 ? { subtasks } : {}),
  };
}

function extractToolDiffs(part: ToolPart): AgentToolDiff[] {
  const metadata =
    part.state.status !== "pending" ? part.state.metadata : undefined;
  const diffs: AgentToolDiff[] = [];

  if (metadata && Array.isArray(metadata.diffs)) {
    for (const item of metadata.diffs) {
      if (item && typeof item === "object" && typeof (item as { file?: unknown }).file === "string") {
        const d = item as { file: string; before?: string; after?: string; patch?: string };
        diffs.push({ path: d.file, before: d.before, after: d.after, patch: d.patch });
      }
    }
  }

  const input = part.state.input;
  const filePath =
    typeof input.filePath === "string"
      ? input.filePath
      : typeof input.path === "string"
        ? input.path
        : undefined;
  if (diffs.length === 0 && filePath && metadata && typeof metadata.diff === "string") {
    diffs.push({ path: filePath, patch: metadata.diff });
  }

  return diffs;
}

function extractToolFilePaths(part: ToolPart, diffs: AgentToolDiff[]): string[] {
  const paths = new Set<string>(diffs.map((d) => d.path));
  const input = part.state.input;
  for (const key of ["filePath", "path", "file"]) {
    const val = input[key];
    if (typeof val === "string" && val.length > 0) {
      paths.add(val);
    }
  }
  return Array.from(paths);
}
