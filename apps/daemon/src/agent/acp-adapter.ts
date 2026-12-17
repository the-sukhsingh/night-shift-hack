import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { Readable, Writable } from "node:stream";
import { pathToFileURL } from "node:url";
import * as acp from "@agentclientprotocol/sdk";
import type {
  AgentCapabilities,
  AgentAuthStatus,
  AgentMessage,
  AgentMessagePart,
  AgentMode,
  AgentModelInfo,
  AgentPromptSendParams,
  AgentQuestionAnswers,
  AgentSessionSummary,
  AgentToolCallPart,
  AgentToolDiff,
} from "@nightshift/protocol";
import { DaemonServiceError } from "../fs-service.js";
import type { AcpAgentPreset } from "./acp-presets.js";
import { AcpSessionStore, type StoredAcpSession } from "./acp-session-store.js";
import { AgentKeyStore } from "./agent-key-store.js";
import { askUserServerCommand, AskUserBridge, type AskUserRequest } from "./ask-user-bridge.js";
import { findOnPath, killTree, needsShell, quoteForShell, runCapture } from "./process-utils.js";
import type { AgentAdapter, NormalizedAgentEvent } from "./types.js";

type Status = "idle" | "running" | "waiting_permission" | "error";

/** ACP's error code for "authenticate first". */
const AUTH_REQUIRED = -32000;

interface Connection {
  proc: ChildProcess;
  conn: acp.ClientConnection;
  init: acp.InitializeResponse;
  /** Chats opened in this agent process (created or loaded). */
  open: Set<string>;
}

interface PendingPermission {
  sessionId: string;
  options: acp.PermissionOption[];
  resolve: (res: acp.RequestPermissionResponse) => void;
}

/** A question the agent asked through ask_user, waiting for the user. */
interface PendingQuestion {
  sessionId: string;
  resolve: (answers: AgentQuestionAnswers | null) => void;
}

/** Live state of one chat while Browcode has it in memory. */
interface Live {
  messages: AgentMessage[];
  /** The assistant message of the turn in progress. */
  turn: AgentMessage | null;
  tools: Map<string, AgentToolCallPart>;
  modelConfigId?: string;
  currentModel?: string;
  /** Agents that predate config options report models in this field. */
  legacyModels?: boolean;
  /** The session option that sets reasoning effort, when the agent has one. */
  effortConfigId?: string;
  currentEffort?: string;
  efforts?: string[];
  lastCost?: number;
}

/**
 * AgentAdapter for any agent that speaks the Agent Client Protocol over stdio
 * (Kiro CLI, Gemini CLI, Claude and Codex through their ACP adapters).
 *
 * The agent process starts on first use. It runs as the user's own installed program
 * with the user's own sign-in or API key; Browcode does not handle credentials.
 */
export class AcpAdapter implements AgentAdapter {
  readonly id: string;
  readonly displayName: string;
  readonly termsUrl: string;
  readonly capabilities: AgentCapabilities = {
    structuredEvents: true,
    streamingDeltas: true,
    toolApprovals: true,
    diffPreview: true,
    modelSelection: true,
    imageAttachments: true,
    ptyFallback: false,
    checkpoints: false,
  };

  private readonly listeners = new Set<(event: NormalizedAgentEvent) => void>();
  private readonly store: AcpSessionStore;
  private workspaceRoot = "";
  private mode: AgentMode = "ask";
  private connection: Connection | null = null;
  private connecting: Promise<Connection> | null = null;
  private stderrTail = "";
  private readonly live = new Map<string, Live>();
  private readonly statuses = new Map<string, Status>();
  private readonly permissions = new Map<string, PendingPermission>();
  /** Serves the ask_user tool the agent gets as an MCP server. */
  private readonly askBridge = new AskUserBridge();
  /** Which chat each ask_user MCP server instance belongs to. */
  private readonly bridgeSessions = new Map<string, string>();
  private readonly questions = new Map<string, PendingQuestion>();
  /** Chats being replayed by session/load; their updates are history Browcode already has. */
  private readonly replaying = new Set<string>();

  constructor(
    private readonly preset: AcpAgentPreset,
    store?: AcpSessionStore,
    private readonly keyStore: AgentKeyStore = new AgentKeyStore(),
  ) {
    this.id = preset.id;
    this.displayName = preset.displayName;
    this.termsUrl = preset.termsUrl;
    this.store = store ?? new AcpSessionStore(preset.id);
  }

  /* ---------------------------------------------------------------- */
  /* Lifecycle                                                         */
  /* ---------------------------------------------------------------- */

  private command(): string | null {
    const override = process.env[this.preset.binEnv];
    if (override) return findOnPath(override) ?? override;
    return findOnPath(this.preset.command);
  }

  /** The key the user saved in the web UI. It wins over an environment variable. */
  private storedKey: string | undefined;

  private async loadKey(): Promise<void> {
    this.storedKey = await this.keyStore.get(this.id).catch(() => undefined);
  }

  private apiKeyVar(): string | undefined {
    if (this.storedKey) return this.preset.apiKeyEnv?.[0];
    return this.preset.apiKeyEnv?.find((name) => !!process.env[name]);
  }

  /** Environment that hands the saved key to the agent under every name it may read. */
  private keyEnv(): Record<string, string> {
    if (!this.storedKey) return {};
    return Object.fromEntries((this.preset.apiKeyEnv ?? []).map((name) => [name, this.storedKey!]));
  }

  async authStatus(): Promise<AgentAuthStatus> {
    await this.loadKey();
    const names = this.preset.apiKeyEnv ?? [];
    const envValue = names.map((n) => process.env[n]).find((v) => !!v);
    const value = this.storedKey ?? envValue;
    const loginSpec = this.preset.login;
    const account = loginSpec ? await this.readAccount() : null;
    return {
      adapterId: this.id,
      apiKey: {
        supported: names.length > 0,
        required: this.preset.requireApiKey === true,
        source: this.storedKey ? "stored" : envValue ? "env" : "none",
        envVars: names,
        ...(value ? { last4: value.slice(-4) } : {}),
        hasStored: !!this.storedKey,
      },
      ...(this.preset.requireApiKey ? {} : { signInHint: this.preset.signInHint }),
      ...(loginSpec && this.command()
        ? {
            login: {
              methods: loginSpec.methods.map(({ id, label, description }) => ({ id, label, description })),
              signedIn: loginSpec.account ? account !== null : null,
              ...(account ? { account } : {}),
              canSignOut: !!loginSpec.logoutArgs && account !== null,
            },
          }
        : {}),
    };
  }

  /** Who is signed in through the agent's own program, or null. */
  async readAccount(): Promise<string | null> {
    const command = this.command();
    const read = this.preset.login?.account;
    if (!command || !read) return null;
    return read(command).catch(() => null);
  }

  /** What to run in a terminal to sign in with one of the agent's own methods. */
  loginSpec(methodId: string): { command: string; args: string[]; env: Record<string, string>; title: string } {
    const method = this.preset.login?.methods.find((m) => m.id === methodId);
    if (!method) throw new DaemonServiceError("AGENT_UNSUPPORTED", `${this.displayName} has no sign-in method "${methodId}".`);
    const command = this.command();
    if (!command) throw new DaemonServiceError("AGENT_UNAVAILABLE", this.preset.installHint);
    return { command, args: method.args, env: { ...method.env }, title: `${this.displayName} sign-in` };
  }

  /** The agent reads its sign-in when it starts, so restart it once a sign-in or sign-out finishes. */
  async afterLogin(): Promise<void> {
    if (this.isBusy()) return;
    await this.applyKeyChange();
  }

  async logout(): Promise<AgentAuthStatus> {
    const args = this.preset.login?.logoutArgs;
    const command = this.command();
    if (!args || !command) {
      throw new DaemonServiceError("AGENT_UNSUPPORTED", `${this.displayName} has no sign-out command.`);
    }
    this.assertIdle();
    const res = await runCapture(command, args, 15000);
    if (res.code !== 0) throw new DaemonServiceError("AGENT_ERROR", `${this.displayName} could not sign out.`);
    await this.applyKeyChange();
    return this.authStatus();
  }

  private isBusy(): boolean {
    for (const status of this.statuses.values()) {
      if (status === "running" || status === "waiting_permission") return true;
    }
    return false;
  }

  async setApiKey(key: string): Promise<AgentAuthStatus> {
    if (!this.preset.apiKeyEnv?.length) {
      throw new DaemonServiceError("AGENT_UNSUPPORTED", `${this.displayName} does not use an API key.`);
    }
    this.assertIdle();
    await this.keyStore.set(this.id, key);
    await this.applyKeyChange();
    return this.authStatus();
  }

  async clearApiKey(): Promise<AgentAuthStatus> {
    this.assertIdle();
    await this.keyStore.clear(this.id);
    await this.applyKeyChange();
    return this.authStatus();
  }

  private assertIdle(): void {
    if (this.isBusy()) {
      throw new DaemonServiceError("AGENT_BUSY", `Stop the running ${this.displayName} chat before changing its sign-in.`);
    }
  }

  /** The agent reads its key when it starts, so restart it. Chats reopen with session/load. */
  private async applyKeyChange(): Promise<void> {
    await this.loadKey();
    if (this.connection || this.connecting) await this.stop();
  }

  async healthCheck(): Promise<{ available: boolean; version?: string; reason?: string }> {
    await this.loadKey();
    if (!this.command()) {
      return { available: false, reason: this.preset.installHint };
    }
    if (this.preset.requireApiKey && !this.apiKeyVar()) {
      return {
        available: false,
        reason: `Set ${this.preset.apiKeyEnv!.join(" or ")} to use ${this.displayName}. It runs with an API key only.`,
      };
    }
    const info = this.connection?.init.agentInfo;
    return { available: true, version: info?.version };
  }

  async start(workspaceRoot: string): Promise<void> {
    await this.stop();
    this.workspaceRoot = path.resolve(workspaceRoot);
  }

  async stop(): Promise<void> {
    for (const [id, p] of this.permissions) {
      p.resolve({ outcome: { outcome: "cancelled" } });
      this.permissions.delete(id);
    }
    this.cancelQuestions();
    this.bridgeSessions.clear();
    const current = this.connection;
    this.connection = null;
    this.connecting = null;
    if (current) {
      current.conn.close();
      const exited = new Promise<void>((resolve) => {
        if (current.proc.exitCode !== null) return resolve();
        current.proc.once("exit", () => resolve());
        setTimeout(resolve, 2000);
      });
      try {
        killTree(current.proc);
      } catch {
        // already gone
      }
      await exited;
    }
    this.live.clear();
    this.statuses.clear();
    await this.askBridge.close();
  }

  private ensureConnection(): Promise<Connection> {
    if (this.connection) return Promise.resolve(this.connection);
    if (!this.connecting) {
      this.connecting = this.connect().finally(() => {
        this.connecting = null;
      });
    }
    return this.connecting;
  }

  private async connect(): Promise<Connection> {
    const command = this.command();
    if (!command) throw new DaemonServiceError("AGENT_UNAVAILABLE", this.preset.installHint);
    await this.loadKey();

    this.stderrTail = "";
    const proc = spawn(quoteForShell(command), this.preset.args, {
      cwd: this.workspaceRoot || undefined,
      shell: needsShell(command),
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
      env: { ...process.env, ...this.preset.env, ...this.keyEnv() },
    });
    proc.stderr?.on("data", (chunk: Buffer) => {
      this.stderrTail = (this.stderrTail + chunk.toString()).slice(-4000);
    });

    const spawned = new Promise<void>((resolve, reject) => {
      proc.once("spawn", () => resolve());
      proc.once("error", reject);
    });
    await spawned;

    const app = acp
      .client({ name: "browcode" })
      .onNotification("session/update", ({ params }) => this.handleUpdate(params))
      .onRequest("session/request_permission", ({ params }) => this.handlePermission(params));

    const stream = acp.ndJsonStream(
      Writable.toWeb(proc.stdin!) as WritableStream<Uint8Array>,
      Readable.toWeb(proc.stdout!) as ReadableStream<Uint8Array>,
    );
    const conn = app.connect(stream);

    proc.once("exit", (code) => this.handleExit(proc, code));

    let init: acp.InitializeResponse;
    try {
      init = await conn.agent.request("initialize", {
        protocolVersion: acp.PROTOCOL_VERSION,
        clientCapabilities: {},
        clientInfo: { name: "browcode", title: "Browcode", version: "0.1.0" },
      });
    } catch (err) {
      killTree(proc);
      throw new DaemonServiceError("AGENT_ERROR", this.describeError(err, "failed to start"));
    }

    const connection: Connection = { proc, conn, init, open: new Set() };
    this.connection = connection;

    // With an API key in the environment, sign in with it up front. Browser and
    // subscription logins are never chosen here.
    if (this.apiKeyVar()) {
      await this.authenticateWithApiKey(connection).catch(() => {});
    }
    return connection;
  }

  private handleExit(proc: ChildProcess, code: number | null): void {
    if (this.connection?.proc !== proc) return;
    this.connection = null;
    for (const [id, p] of this.permissions) {
      p.resolve({ outcome: { outcome: "cancelled" } });
      this.permissions.delete(id);
    }
    this.cancelQuestions();
    for (const [sessionId, status] of this.statuses) {
      if (status === "running" || status === "waiting_permission") {
        this.setStatus(sessionId, "error", `${this.displayName} exited (code ${code ?? "?"}). ${this.stderrTail.trim().slice(-500)}`);
      }
    }
  }

  private async authenticateWithApiKey(connection: Connection): Promise<boolean> {
    const method = (connection.init.authMethods ?? []).find((m) =>
      /api[\s_-]?key/i.test(`${m.id} ${m.name}`),
    );
    if (!method) return false;
    await connection.conn.agent.request("authenticate", { methodId: method.id });
    return true;
  }

  /** Runs an agent request, signing in with the API key once if the agent asks for it. */
  private async withAuth<T>(connection: Connection, run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (err) {
      if (!(err instanceof acp.RequestError) || err.code !== AUTH_REQUIRED) throw err;
      if (this.apiKeyVar() && (await this.authenticateWithApiKey(connection).catch(() => false))) {
        return run();
      }
      throw new DaemonServiceError("AGENT_AUTH", `${this.displayName} needs you to sign in. ${this.preset.signInHint}`);
    }
  }

  private describeError(err: unknown, action: string): string {
    const msg = err instanceof Error ? err.message : String(err);
    const tail = this.stderrTail.trim().slice(-500);
    return `${this.displayName} ${action}: ${msg}${tail ? `\n${tail}` : ""}`;
  }

  getMode(): AgentMode {
    return this.mode;
  }

  setMode(mode: AgentMode): void {
    this.mode = mode;
    this.emit({ topic: "agent.mode.changed", payload: { adapterId: this.id, mode } });
  }

  onEvent(listener: (event: NormalizedAgentEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /* ---------------------------------------------------------------- */
  /* Sessions                                                          */
  /* ---------------------------------------------------------------- */

  async listModels(): Promise<AgentModelInfo[]> {
    return this.store.getModels();
  }

  async listSessions(): Promise<AgentSessionSummary[]> {
    const stored = await this.store.list(this.workspaceRoot);
    return stored.map((s) => this.summary(s));
  }

  async createSession(opts?: { title?: string }): Promise<AgentSessionSummary> {
    const connection = await this.ensureConnection();
    const bridgeId = randomUUID();
    const mcpServers = await this.askUserServers(bridgeId);
    const res = await this.withAuth(connection, () =>
      connection.conn.agent.request("session/new", { cwd: this.workspaceRoot, mcpServers }),
    ).catch((err) => {
      this.askBridge.unregister(bridgeId);
      if (err instanceof DaemonServiceError) throw err;
      throw new DaemonServiceError("AGENT_ERROR", this.describeError(err, "could not start a chat"));
    });
    this.bridgeSessions.set(bridgeId, res.sessionId);

    connection.open.add(res.sessionId);
    const live = this.ensureLive(res.sessionId, []);
    await this.readModels(live, res);

    const now = Date.now();
    const stored: StoredAcpSession = {
      id: res.sessionId,
      workspaceRoot: this.workspaceRoot,
      title: opts?.title || "New Chat",
      createdAt: now,
      updatedAt: now,
    };
    await this.store.upsert(stored);
    await this.store.writeTranscript(stored.id, []);
    const summary = this.summary(stored);
    this.emit({ topic: "agent.session.updated", payload: summary });
    return summary;
  }

  async getSessionHistory(sessionId: string): Promise<{ session: AgentSessionSummary; messages: AgentMessage[] }> {
    const stored = await this.requireStored(sessionId);
    const messages = this.live.get(sessionId)?.messages ?? (await this.store.readTranscript(sessionId));
    return { session: this.summary(stored), messages };
  }

  async deleteSession(sessionId: string): Promise<void> {
    const connection = this.connection;
    if (connection?.init.agentCapabilities?.sessionCapabilities?.delete) {
      await connection.conn.agent.request("session/delete", { sessionId }).catch(() => {});
    }
    connection?.open.delete(sessionId);
    this.live.delete(sessionId);
    this.statuses.delete(sessionId);
    await this.store.remove(sessionId);
  }

  async renameSession(sessionId: string, title: string): Promise<AgentSessionSummary> {
    const stored = await this.requireStored(sessionId);
    const next = { ...stored, title, updatedAt: Date.now() };
    await this.store.upsert(next);
    const connection = this.connection;
    if (connection?.open.has(sessionId) && connection.init.agentCapabilities?.sessionCapabilities?.title) {
      await connection.conn.agent.request("session/set_title", { sessionId, title }).catch(() => {});
    }
    const summary = this.summary(next);
    this.emit({ topic: "agent.session.updated", payload: summary });
    return summary;
  }

  async revertSession(): Promise<AgentSessionSummary> {
    throw new DaemonServiceError("AGENT_UNSUPPORTED", `${this.displayName} chats cannot be restored to a checkpoint.`);
  }

  async unrevertSession(): Promise<AgentSessionSummary> {
    throw new DaemonServiceError("AGENT_UNSUPPORTED", `${this.displayName} chats cannot be restored to a checkpoint.`);
  }

  /** Makes sure the agent process knows this chat, loading it after a restart. */
  private async openSession(connection: Connection, sessionId: string): Promise<Live> {
    const live = this.live.get(sessionId) ?? this.ensureLive(sessionId, await this.store.readTranscript(sessionId));
    if (connection.open.has(sessionId)) return live;

    if (!connection.init.agentCapabilities?.loadSession) {
      throw new DaemonServiceError(
        "AGENT_UNSUPPORTED",
        `${this.displayName} cannot reopen this chat after a restart. Start a new chat.`,
      );
    }
    const bridgeId = randomUUID();
    this.bridgeSessions.set(bridgeId, sessionId);
    const mcpServers = await this.askUserServers(bridgeId);
    this.replaying.add(sessionId);
    try {
      const res = await this.withAuth(connection, () =>
        connection.conn.agent.request("session/load", { sessionId, cwd: this.workspaceRoot, mcpServers }),
      );
      await this.readModels(live, res ?? {});
    } catch (err) {
      if (err instanceof DaemonServiceError) throw err;
      throw new DaemonServiceError("AGENT_ERROR", this.describeError(err, "could not reopen this chat"));
    } finally {
      this.replaying.delete(sessionId);
    }
    connection.open.add(sessionId);
    return live;
  }

  /* ---------------------------------------------------------------- */
  /* Prompts                                                           */
  /* ---------------------------------------------------------------- */

  async sendPrompt(input: Omit<AgentPromptSendParams, "adapterId">): Promise<void> {
    const stored = await this.requireStored(input.sessionId);
    const connection = await this.ensureConnection();
    const live = await this.openSession(connection, input.sessionId);

    if (input.model && input.model.modelId !== live.currentModel) {
      await this.setModel(connection, input.sessionId, live, input.model.modelId).catch(() => {});
    }
    if (input.effort && live.effortConfigId && input.effort !== live.currentEffort) {
      await connection.conn.agent
        .request("session/set_config_option", { sessionId: input.sessionId, configId: live.effortConfigId, value: input.effort })
        .then(() => {
          live.currentEffort = input.effort;
        })
        .catch(() => {});
    }

    const prompt = this.buildPrompt(connection, input);
    const now = Date.now();

    const userId = `u_${now}_${randomUUID().slice(0, 8)}`;
    const user: AgentMessage = {
      id: userId,
      sessionId: input.sessionId,
      role: "user",
      createdAt: now,
      parts: [{ partType: "text", partId: `${userId}_text`, text: input.text }],
      attachments: input.attachments.length > 0 ? input.attachments : undefined,
    };
    live.messages.push(user);
    this.emit({
      topic: "agent.message.delta",
      payload: {
        adapterId: this.id,
        sessionId: input.sessionId,
        messageId: userId,
        role: "user",
        partId: `${userId}_text`,
        partType: "text",
        delta: input.text,
        fullText: input.text,
      },
    });

    live.turn = this.startAssistant(input.sessionId, live);
    this.setStatus(input.sessionId, "running");

    const title = stored.title === "New Chat" ? titleFrom(input.text) : stored.title;
    const updated = { ...stored, title, updatedAt: now };
    await this.store.upsert(updated);
    this.emit({ topic: "agent.session.updated", payload: this.summary(updated) });

    void connection.conn.agent
      .request("session/prompt", { sessionId: input.sessionId, prompt })
      .then((res) => {
        live.turn = null;
        if (res.stopReason === "refusal") {
          this.setStatus(input.sessionId, "error", `${this.displayName} declined to continue this request.`);
        } else {
          this.setStatus(input.sessionId, "idle");
        }
      })
      .catch((err) => {
        live.turn = null;
        const message =
          err instanceof acp.RequestError && err.code === AUTH_REQUIRED
            ? `${this.displayName} needs you to sign in. ${this.preset.signInHint}`
            : this.describeError(err, "stopped with an error");
        this.setStatus(input.sessionId, "error", message);
      })
      .finally(() => void this.persist(input.sessionId));
  }

  private buildPrompt(connection: Connection, input: Omit<AgentPromptSendParams, "adapterId">): acp.ContentBlock[] {
    const canImage = connection.init.agentCapabilities?.promptCapabilities?.image === true;
    const blocks: acp.ContentBlock[] = [];
    const context: string[] = [];
    for (const att of input.attachments) {
      if (att.kind === "file") {
        const abs = path.resolve(this.workspaceRoot, att.path);
        blocks.push({ type: "resource_link", uri: pathToFileURL(abs).href, name: path.basename(att.path) });
      } else if (att.kind === "folder") {
        context.push(`Attached folder: \`${att.path}\``);
      } else if (att.kind === "selection") {
        context.push(
          `Selected code in \`${att.path}\` (lines ${att.startLine}-${att.endLine}):\n\`\`\`\n${att.text}\n\`\`\``,
        );
      } else if (att.kind === "image" && canImage) {
        blocks.push({ type: "image", data: att.dataBase64, mimeType: att.mimeType });
      }
    }
    const text = context.length > 0 ? `${context.join("\n\n")}\n\n${input.text}` : input.text;
    return [{ type: "text", text }, ...blocks];
  }

  async abort(sessionId: string): Promise<void> {
    this.cancelQuestions(sessionId);
    for (const [id, p] of this.permissions) {
      if (p.sessionId !== sessionId) continue;
      p.resolve({ outcome: { outcome: "cancelled" } });
      this.permissions.delete(id);
    }
    await this.connection?.conn.agent.notify("session/cancel", { sessionId }).catch(() => {});
  }

  async respondPermission(req: {
    sessionId: string;
    permissionId: string;
    decision: "once" | "always" | "reject";
  }): Promise<void> {
    const pending = this.permissions.get(req.permissionId);
    if (!pending) return;
    this.permissions.delete(req.permissionId);
    const option = pickOption(pending.options, req.decision);
    pending.resolve(
      option ? { outcome: { outcome: "selected", optionId: option.optionId } } : { outcome: { outcome: "cancelled" } },
    );
    this.setStatus(req.sessionId, "running");
  }

  /** The MCP server list for a chat: Browcode's own ask_user tool. */
  private async askUserServers(bridgeId: string): Promise<acp.McpServer[]> {
    const endpoint = await this.askBridge.register(bridgeId, (req, signal) => this.askUser(bridgeId, req, signal));
    const { command, args } = askUserServerCommand();
    return [
      {
        name: "browcode",
        command,
        args,
        env: [
          { name: "BROWCODE_ASK_URL", value: endpoint.url },
          { name: "BROWCODE_ASK_TOKEN", value: endpoint.token },
        ],
      },
    ];
  }

  /** The agent called ask_user: show the questions and wait for the user. */
  private askUser(bridgeId: string, req: AskUserRequest, signal: AbortSignal): Promise<AgentQuestionAnswers | null> {
    const sessionId = this.bridgeSessions.get(bridgeId);
    if (!sessionId || signal.aborted) return Promise.resolve(null);
    return new Promise((resolve) => {
      const questionId = `ask_${randomUUID()}`;
      const finish = (answers: AgentQuestionAnswers | null) => {
        if (!this.questions.delete(questionId)) return;
        signal.removeEventListener("abort", onAbort);
        this.emit({ topic: "agent.question.resolved", payload: { adapterId: this.id, sessionId, questionId } });
        if (this.statuses.get(sessionId) === "waiting_permission" && !this.hasPending(sessionId)) {
          this.setStatus(sessionId, "running");
        }
        resolve(answers);
      };
      const onAbort = () => finish(null);
      signal.addEventListener("abort", onAbort, { once: true });
      this.questions.set(questionId, { sessionId, resolve: finish });
      this.setStatus(sessionId, "waiting_permission");
      this.emit({
        topic: "agent.question.requested",
        payload: { sessionId, questionId, adapterId: this.id, title: req.title, questions: req.questions },
      });
    });
  }

  async respondQuestion(req: { sessionId: string; questionId: string; answers?: AgentQuestionAnswers }): Promise<void> {
    const pending = this.questions.get(req.questionId);
    if (!pending || pending.sessionId !== req.sessionId) return;
    pending.resolve(req.answers ?? null);
  }

  /** Dismisses the open questions of one chat, or of every chat. */
  private cancelQuestions(sessionId?: string): void {
    for (const pending of [...this.questions.values()]) {
      if (!sessionId || pending.sessionId === sessionId) pending.resolve(null);
    }
  }

  private hasPending(sessionId: string): boolean {
    for (const p of this.permissions.values()) if (p.sessionId === sessionId) return true;
    for (const q of this.questions.values()) if (q.sessionId === sessionId) return true;
    return false;
  }

  private handlePermission(params: acp.RequestPermissionRequest): Promise<acp.RequestPermissionResponse> {
    if (this.mode === "yolo") {
      const option = pickOption(params.options, "always");
      return Promise.resolve(
        option ? { outcome: { outcome: "selected", optionId: option.optionId } } : { outcome: { outcome: "cancelled" } },
      );
    }
    return new Promise((resolve) => {
      const permissionId = `perm_${randomUUID()}`;
      this.permissions.set(permissionId, { sessionId: params.sessionId, options: params.options, resolve });
      this.setStatus(params.sessionId, "waiting_permission");
      const input = params.toolCall.rawInput;
      const command = input && typeof input === "object" ? (input as { command?: unknown }).command : undefined;
      this.emit({
        topic: "agent.permission.requested",
        payload: {
          sessionId: params.sessionId,
          permissionId,
          adapterId: this.id,
          title: params.toolCall.title || "Run a tool",
          toolName: params.toolCall.kind ?? undefined,
          pattern: typeof command === "string" ? command : Array.isArray(command) ? command.map(String) : undefined,
          metadata: input && typeof input === "object" ? (input as Record<string, unknown>) : undefined,
        },
      });
    });
  }

  /* ---------------------------------------------------------------- */
  /* Session updates                                                   */
  /* ---------------------------------------------------------------- */

  private handleUpdate(params: acp.SessionNotification): void {
    const sessionId = params.sessionId;
    if (this.replaying.has(sessionId)) return;
    const live = this.live.get(sessionId);
    if (!live) return;
    const update = params.update;

    switch (update.sessionUpdate) {
      case "agent_message_chunk":
      case "agent_thought_chunk": {
        if (update.content.type !== "text") return;
        const turn = this.currentTurn(sessionId, live);
        const kind = update.sessionUpdate === "agent_message_chunk" ? "text" : "reasoning";
        const last = turn.parts[turn.parts.length - 1];
        let part: Extract<AgentMessagePart, { partType: "text" | "reasoning" }>;
        if (last && last.partType === kind) {
          part = last;
          part.text += update.content.text;
        } else {
          part = { partType: kind, partId: `${turn.id}_p${turn.parts.length}`, text: update.content.text };
          turn.parts.push(part);
        }
        this.emit({
          topic: "agent.message.delta",
          payload: {
            adapterId: this.id,
            sessionId,
            messageId: turn.id,
            role: "assistant",
            partId: part.partId,
            partType: kind,
            delta: update.content.text,
            fullText: part.text,
          },
        });
        return;
      }

      case "tool_call":
      case "tool_call_update": {
        const turn = this.currentTurn(sessionId, live);
        const prev = live.tools.get(update.toolCallId);
        const part = mergeToolCall(prev, update);
        live.tools.set(update.toolCallId, part);
        const idx = turn.parts.findIndex((p) => p.partType === "tool" && p.callId === part.callId);
        if (idx >= 0) turn.parts[idx] = part;
        else turn.parts.push(part);
        this.emitTool(sessionId, turn.id, part);
        return;
      }

      case "plan": {
        const turn = this.currentTurn(sessionId, live);
        const part: AgentToolCallPart = {
          partType: "tool",
          callId: `${turn.id}_plan`,
          toolName: "todowrite",
          status: "completed",
          input: {
            todos: update.entries.map((e, i) => ({
              id: String(i),
              content: e.content,
              status: e.status,
              priority: e.priority,
            })),
          },
        };
        const idx = turn.parts.findIndex((p) => p.partType === "tool" && p.callId === part.callId);
        if (idx >= 0) turn.parts[idx] = part;
        else turn.parts.push(part);
        this.emitTool(sessionId, turn.id, part);
        return;
      }

      case "usage_update": {
        const turn = live.turn;
        if (!turn) return;
        let cost: number | undefined;
        if (update.cost && update.cost.currency === "USD") {
          cost = Math.max(0, update.cost.amount - (live.lastCost ?? 0));
          live.lastCost = update.cost.amount;
        }
        turn.usage = { input: update.used, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0, cost };
        this.emit({
          topic: "agent.message.updated",
          payload: {
            adapterId: this.id,
            sessionId,
            messageId: turn.id,
            role: "assistant",
            createdAt: turn.createdAt,
            usage: turn.usage,
            providerId: turn.providerId,
            modelId: turn.modelId,
          },
        });
        return;
      }

      case "config_option_update":
        void this.readModels(live, { configOptions: update.configOptions });
        return;

      case "session_info_update":
        if (update.title) void this.applyAgentTitle(sessionId, update.title);
        return;

      default:
        return;
    }
  }

  private async applyAgentTitle(sessionId: string, title: string): Promise<void> {
    const stored = await this.store.get(sessionId);
    if (!stored) return;
    const next = { ...stored, title, updatedAt: Date.now() };
    await this.store.upsert(next);
    this.emit({ topic: "agent.session.updated", payload: this.summary(next) });
  }

  private currentTurn(sessionId: string, live: Live): AgentMessage {
    if (!live.turn) live.turn = this.startAssistant(sessionId, live);
    return live.turn;
  }

  private startAssistant(sessionId: string, live: Live): AgentMessage {
    const now = Date.now();
    const msg: AgentMessage = {
      id: `a_${now}_${randomUUID().slice(0, 8)}`,
      sessionId,
      role: "assistant",
      createdAt: now,
      parts: [],
      providerId: this.id,
      modelId: live.currentModel,
    };
    live.messages.push(msg);
    this.emit({
      topic: "agent.message.updated",
      payload: {
        adapterId: this.id,
        sessionId,
        messageId: msg.id,
        role: "assistant",
        createdAt: now,
        providerId: msg.providerId,
        modelId: msg.modelId,
      },
    });
    return msg;
  }

  private emitTool(sessionId: string, messageId: string, part: AgentToolCallPart): void {
    this.emit({ topic: "agent.tool.updated", payload: { adapterId: this.id, sessionId, messageId, part } });
  }

  /* ---------------------------------------------------------------- */
  /* Models                                                            */
  /* ---------------------------------------------------------------- */

  private async readModels(
    live: Live,
    res: { configOptions?: acp.SessionConfigOption[] | null; [key: string]: unknown },
  ): Promise<void> {
    let models: AgentModelInfo[] = [];
    const effortOption = res.configOptions?.find(
      (o) => o.type === "select" && (o.category === "thought_level" || /effort|reasoning|thought/i.test(o.id)),
    );
    if (effortOption && effortOption.type === "select") {
      live.effortConfigId = effortOption.id;
      live.currentEffort = effortOption.currentValue;
      live.efforts = effortOption.options.flatMap((o) => ("group" in o ? o.options : [o])).map((o) => o.value);
    }
    const option = res.configOptions?.find((o) => o.category === "model" && o.type === "select");
    if (option && option.type === "select") {
      live.modelConfigId = option.id;
      live.currentModel = option.currentValue;
      live.legacyModels = false;
      const flat = option.options.flatMap((o) => ("group" in o ? o.options : [o]));
      models = flat.map((o) => ({
        adapterId: this.id,
        providerId: this.id,
        modelId: o.value,
        displayName: `${this.displayName} / ${o.name}`,
        efforts: live.efforts,
      }));
    } else {
      // Older agents report { models: { currentModelId, availableModels } } on session/new.
      const legacy = res.models as
        | { currentModelId?: string; availableModels?: Array<{ modelId: string; name?: string }> }
        | undefined;
      if (legacy?.availableModels?.length) {
        live.legacyModels = true;
        live.currentModel = legacy.currentModelId;
        models = legacy.availableModels.map((m) => ({
          adapterId: this.id,
          providerId: this.id,
          modelId: m.modelId,
          displayName: `${this.displayName} / ${m.name || m.modelId}`,
        }));
      }
    }
    if (models.length === 0 && live.efforts) {
      // Effort changed on its own (config_option_update): refresh the stored models with it.
      models = (await this.store.getModels()).map((m) => ({ ...m, efforts: live.efforts }));
    }
    if (models.length > 0) await this.store.setModels(models);
  }

  private async setModel(connection: Connection, sessionId: string, live: Live, modelId: string): Promise<void> {
    if (live.modelConfigId) {
      const res = await connection.conn.agent.request("session/set_config_option", {
        sessionId,
        configId: live.modelConfigId,
        value: modelId,
      });
      live.currentModel = modelId;
      await this.readModels(live, res);
    } else if (live.legacyModels) {
      await connection.conn.agent.request("session/set_model", { sessionId, modelId });
      live.currentModel = modelId;
    }
  }

  /* ---------------------------------------------------------------- */
  /* Helpers                                                           */
  /* ---------------------------------------------------------------- */

  private ensureLive(sessionId: string, messages: AgentMessage[]): Live {
    let live = this.live.get(sessionId);
    if (!live) {
      live = { messages, turn: null, tools: new Map() };
      this.live.set(sessionId, live);
    }
    return live;
  }

  private async persist(sessionId: string): Promise<void> {
    const live = this.live.get(sessionId);
    if (!live) return;
    await this.store.writeTranscript(sessionId, live.messages).catch(() => {});
    const stored = await this.store.get(sessionId);
    if (stored) {
      const next = { ...stored, updatedAt: Date.now() };
      await this.store.upsert(next);
      this.emit({ topic: "agent.session.updated", payload: this.summary(next) });
    }
  }

  private async requireStored(sessionId: string): Promise<StoredAcpSession> {
    const stored = await this.store.get(sessionId);
    if (!stored) throw new DaemonServiceError("ENOENT", `Session not found: ${sessionId}`);
    return stored;
  }

  private summary(s: StoredAcpSession): AgentSessionSummary {
    return {
      id: s.id,
      adapterId: this.id,
      title: s.title,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
      status: this.statuses.get(s.id) ?? "idle",
    };
  }

  private setStatus(sessionId: string, status: Status, error?: string): void {
    this.statuses.set(sessionId, status);
    this.emit({
      topic: "agent.status",
      payload: { adapterId: this.id, sessionId, status, ...(error ? { error } : {}) },
    });
  }

  private emit(event: NormalizedAgentEvent): void {
    for (const listener of this.listeners) listener(event);
  }
}

/* ------------------------------------------------------------------ */
/* Mapping                                                             */
/* ------------------------------------------------------------------ */

function titleFrom(text: string): string {
  const line = text.trim().split(/\r?\n/)[0] ?? "";
  return line.length > 60 ? `${line.slice(0, 57)}...` : line || "New Chat";
}

function pickOption(
  options: acp.PermissionOption[],
  decision: "once" | "always" | "reject",
): acp.PermissionOption | undefined {
  const order: acp.PermissionOptionKind[] =
    decision === "always"
      ? ["allow_always", "allow_once"]
      : decision === "once"
        ? ["allow_once", "allow_always"]
        : ["reject_once", "reject_always"];
  for (const kind of order) {
    const found = options.find((o) => o.kind === kind);
    if (found) return found;
  }
  return undefined;
}

/** Tool names the chat UI already knows how to render. */
function toolNameFor(kind: acp.ToolKind | null | undefined, diffs: AgentToolDiff[]): string {
  switch (kind) {
    case "read":
      return "read";
    case "edit":
      return "edit";
    case "delete":
    case "move":
      return diffs.length > 0 ? "edit" : kind;
    case "search":
      return "grep";
    case "execute":
      return "bash";
    case "fetch":
      return "webfetch";
    case "think":
      return "think";
    default:
      return diffs.length > 0 ? "edit" : "tool";
  }
}

const STATUS: Record<acp.ToolCallStatus, AgentToolCallPart["status"]> = {
  pending: "pending",
  in_progress: "running",
  completed: "completed",
  failed: "error",
};

function mergeToolCall(prev: AgentToolCallPart | undefined, update: acp.ToolCall | acp.ToolCallUpdate): AgentToolCallPart {
  const diffs: AgentToolDiff[] = [...(prev?.diffs ?? [])];
  const texts: string[] = [];
  for (const c of update.content ?? []) {
    if (c.type === "diff") {
      const d = { path: c.path, before: c.oldText ?? "", after: c.newText };
      const i = diffs.findIndex((x) => x.path === c.path);
      if (i >= 0) diffs[i] = d;
      else diffs.push(d);
    } else if (c.type === "content" && c.content.type === "text") {
      texts.push(c.content.text);
    }
  }

  const rawOutput = update.rawOutput;
  let output = texts.length > 0 ? texts.join("\n") : prev?.output;
  if (texts.length === 0 && rawOutput !== undefined && rawOutput !== null) {
    if (typeof rawOutput === "string") output = rawOutput;
    else if (typeof rawOutput === "object") {
      const r = rawOutput as { output?: unknown; stdout?: unknown; formatted_output?: unknown };
      const s = r.formatted_output ?? r.output ?? r.stdout;
      if (typeof s === "string") output = s;
    }
  }

  const kind = update.kind ?? (prev ? undefined : "other");
  const status = update.status ? STATUS[update.status] : (prev?.status ?? "pending");
  const locations = (update.locations ?? []).map((l) => l.path);
  const filePaths = Array.from(new Set([...(prev?.filePaths ?? []), ...locations, ...diffs.map((d) => d.path)]));
  const rawInput = update.rawInput ?? prev?.input;
  const input =
    rawInput && typeof rawInput === "object"
      ? { ...(locations[0] ? { filePath: locations[0] } : {}), ...(rawInput as Record<string, unknown>) }
      : locations[0]
        ? { filePath: locations[0] }
        : rawInput;

  const exit = rawOutput && typeof rawOutput === "object" ? (rawOutput as { exit_code?: unknown; exitCode?: unknown }) : undefined;
  const exitCode = typeof exit?.exit_code === "number" ? exit.exit_code : typeof exit?.exitCode === "number" ? exit.exitCode : prev?.exitCode;

  return {
    partType: "tool",
    callId: update.toolCallId,
    toolName: kind ? toolNameFor(kind, diffs) : (prev?.toolName ?? "tool"),
    status,
    input,
    output: status === "error" ? prev?.output : output,
    error: status === "error" ? (output ?? "Tool failed") : undefined,
    diffs: diffs.length > 0 ? diffs : undefined,
    filePaths: filePaths.length > 0 ? filePaths : undefined,
    title: update.title ?? prev?.title,
    ...(exitCode !== undefined ? { exitCode } : {}),
  };
}
