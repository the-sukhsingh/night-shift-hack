import type {
  AgentAdapterInfo,
  AgentContextAttachment,
  AgentMessage,
  AgentAuthStatus,
  AgentMode,
  AgentModelInfo,
  AgentPermissionRequest,
  AgentProviderInfo,
  AgentQuestionAnswers,
  AgentQuestionRequest,
  AgentSessionSummary,
  FileEntry,
  GitStatusResult,
  PtyInfo,
  SessionInfoResult,
  TunnelInfo,
  TunnelProtocol,
} from "@nightshift/protocol";
import {
  BrowcodeClientTransport,
  type TransportConnectionState,
} from "@nightshift/transport-client";
import { create } from "zustand";
import { baseName } from "../lib/language.js";
import { MAX_MEDIA_BYTES, mediaInfo } from "../lib/media.js";
import { pickEffort, readEffort, saveEffort, type ReasoningEffortLevel } from "../lib/effort.js";
import type { MediaPayload } from "../components/MediaViewer.js";
import {
  clearReconnectSession,
  loadReconnectSession,
  saveReconnectSession,
  saveRelayUrlPreference,
} from "../lib/session-storage.js";

export interface EditorTab {
  path: string;
  name: string;
  content: string;
  savedContent: string;
  mtimeMs: number;
  isBinary: boolean;
  truncated: boolean;
  /** Set for images, audio, video and PDF, which open in a viewer instead of the text editor. */
  media?: MediaPayload;
  dirty: boolean;
  revealLine?: number;
  revealColumn?: number;
}

export interface DiffTab {
  path: string;
  staged: boolean;
  originalContent: string;
  modifiedContent: string;
}

export interface EditorSelectionContext {
  path: string;
  startLine: number;
  endLine: number;
  text: string;
}

export type LeftPanelTab = "files" | "search" | "git";

type PtyDataListener = (data: string) => void;
const ptyListeners = new Map<string, Set<PtyDataListener>>();

/** Output of agent sign-in terminals, kept so a terminal that mounts late still shows the link. */
const loginBacklog = new Map<string, string>();
const loginUnsubs = new Map<string, () => void>();

export function getLoginBacklog(ptyId: string): string {
  return loginBacklog.get(ptyId) ?? "";
}

/** Subscribe directly to high-throughput PTY byte output without re-rendering React trees. */
export function subscribePtyData(ptyId: string, listener: PtyDataListener): () => void {
  let set = ptyListeners.get(ptyId);
  if (!set) {
    set = new Set();
    ptyListeners.set(ptyId, set);
  }
  set.add(listener);
  return () => {
    set?.delete(listener);
    if (set && set.size === 0) ptyListeners.delete(ptyId);
  };
}

export interface NightShiftClarifyQuestion {
  id: string;
  question: string;
  options: string[];
  required: boolean;
}

export interface NightShiftDagBlock {
  id: string;
  template: "sonarqube-remediate" | "test-gen" | "cve-patch" | "repo-audit" | "morning-report";
  label: string;
  enabled: boolean;
}

export interface NightShiftTask {
  id: string;
  status: "[ ]" | "[/]" | "[x]" | "[!]";
  role: "scanner" | "tirion" | "verifier" | "reporter";
  title: string;
  retries?: number;
  maxRetries?: number;
}

export interface NightShiftActivityEntry {
  id: string;
  time: string;
  agent: string;
  message: string;
}

export interface NightShiftState {
  prompt: string;
  triggerMode: "adhoc" | "cron_create";
  cronExpr: string;
  channels: Array<"github" | "discord" | "slack" | "email">;
  blocks: NightShiftDagBlock[];
  questions: NightShiftClarifyQuestion[];
  answers: Record<string, string>;
  inspectorOpen: boolean;
  activeRun: {
    runId: string;
    branch: string;
    status: string;
    prMode?: string;
    tasks: NightShiftTask[];
    gateStatus?: "OK" | "ERROR";
  } | null;
  feed: NightShiftActivityEntry[];
}

export type AppMode = "agent" | "ide" | "nightshift";

const APP_MODE_KEY = "browcode-app-mode";

/** Agent mode is the default; the last choice is remembered. */
function readAppMode(): AppMode {
  try {
    const saved = localStorage.getItem(APP_MODE_KEY);
    if (saved === "ide" || saved === "nightshift") return saved;
    return "agent";
  } catch {
    return "agent";
  }
}

export type AgentPanelTab = "changes" | "git" | "terminal";
export interface AgentPanelState {
  open: boolean;
  tab: AgentPanelTab;
}

const AGENT_PANEL_KEY = "browcode-agent-panel";
const AGENT_SIDEBAR_KEY = "browcode-agent-sidebar";

function readStoredBool(key: string, fallback: boolean): boolean {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : raw === "true";
  } catch {
    return fallback;
  }
}

function readAgentPanel(): AgentPanelState {
  try {
    const raw = JSON.parse(localStorage.getItem(AGENT_PANEL_KEY) ?? "null") as Partial<AgentPanelState> | null;
    const tab = raw?.tab === "git" || raw?.tab === "terminal" ? raw.tab : "changes";
    return { open: raw?.open === true, tab };
  } catch {
    return { open: false, tab: "changes" };
  }
}

/** OpenCode loads its provider catalogue on first start, which can take longer than a normal call. */
const MODELS_TIMEOUT_MS = 90_000;

const AGENT_ADAPTER_KEY = "browcode-agent-adapter";

/** The agent new chats use. Remembered; OpenCode until the user picks another. */
function readDraftAdapter(): string {
  try {
    return localStorage.getItem(AGENT_ADAPTER_KEY) || "opencode";
  } catch {
    return "opencode";
  }
}

export type ModelRef = { providerId: string; modelId: string };

/** The agent of the open chat, or the one a new chat will use. */
export function activeAdapterIdOf(
  s: Pick<BrowcodeState, "agentSessions" | "activeAgentSessionId" | "draftAdapterId">,
): string {
  const session = s.activeAgentSessionId ? s.agentSessions.find((x) => x.id === s.activeAgentSessionId) : undefined;
  return session?.adapterId ?? s.draftAdapterId;
}

function adapterOfSession(s: BrowcodeState, sessionId: string): string {
  return s.agentSessions.find((x) => x.id === sessionId)?.adapterId ?? s.draftAdapterId;
}

export interface QueuedPrompt {
  id: string;
  text: string;
  attachments: AgentContextAttachment[];
}

type StoreGet = () => BrowcodeState;
type StoreSet = (fn: (s: BrowcodeState) => Partial<BrowcodeState>) => void;

/** Pop the first queued prompt of a session and send it. */
function dispatchNextQueued(get: StoreGet, set: StoreSet, sessionId: string) {
  const next = get().queuedPrompts[sessionId]?.[0];
  if (!next) return;
  set((s) => ({ queuedPrompts: { ...s.queuedPrompts, [sessionId]: (s.queuedPrompts[sessionId] ?? []).slice(1) } }));
  void get().sendAgentPrompt(next.text, next.attachments, sessionId);
}
export interface BrowcodeState {
  transport: BrowcodeClientTransport | null;
  relayUrl: string;
  connectionState: TransportConnectionState;
  sessionInfo: SessionInfoResult | null;
  connectError: string | null;

  // Layout
  leftPanel: LeftPanelTab;
  showLeftPanel: boolean;
  showTerminal: boolean;
  showChat: boolean;
  /** "agent" shows only the chats; "ide" is the full workbench. */
  appMode: AppMode;
  setAppMode: (mode: AppMode) => void;
  nightshift: NightShiftState;
  setNightShift: (patch: Partial<NightShiftState>) => void;
  pushNightShiftLog: (agent: string, message: string) => void;
  /** The collapsible right panel of Agent mode: changes, source control and terminal. */
  agentPanel: AgentPanelState;
  setAgentPanel: (patch: Partial<AgentPanelState>) => void;
  /** The chat list column of Agent mode on wide screens. Remembered. */
  agentSidebarOpen: boolean;
  setAgentSidebarOpen: (open: boolean) => void;
  /** The chat list drawer on narrow screens. Closed on every load. */
  chatsDrawerOpen: boolean;
  setChatsDrawerOpen: (open: boolean) => void;
  shortcutsOpen: boolean;
  setShortcutsOpen: (open: boolean) => void;
  /** The Manage agents dialog: install state, sign-in and API keys. */
  manageAgentsOpen: boolean;
  setManageAgentsOpen: (open: boolean) => void;
  /** Sign-in state per agent, by adapter id. Never holds a key. */
  agentAuth: Record<string, AgentAuthStatus>;
  /** Why the sign-in details could not be read, e.g. a daemon older than this page. */
  agentAuthError: string | null;
  /** The sign-in terminal of each agent: running while the user signs in. */
  agentLogins: Record<string, { ptyId: string; state: "running" | "done" | "failed" }>;
  startAgentLogin: (adapterId: string, methodId: string) => Promise<void>;
  cancelAgentLogin: (adapterId: string) => Promise<void>;
  signOutAgent: (adapterId: string) => Promise<void>;
  /** Model providers OpenCode can use, for the Models tab. */
  providers: AgentProviderInfo[];
  providersError: string | null;
  /** The last finished provider sign-in, so the panel that started it can react. */
  providerResult: { providerId: string; ok: boolean; error?: string; at: number } | null;
  loadProviders: () => Promise<void>;
  connectProviderKey: (providerId: string, apiKey: string) => Promise<void>;
  startProviderOAuth: (
    providerId: string,
    method: number,
  ) => Promise<{ url: string; instructions: string; mode: "auto" | "code" }>;
  submitProviderOAuth: (providerId: string, method: number, code: string) => Promise<void>;
  loadAgentAuth: () => Promise<void>;
  saveAgentApiKey: (adapterId: string, apiKey: string) => Promise<void>;
  removeAgentApiKey: (adapterId: string) => Promise<void>;
  quickOpenVisible: boolean;

  // Workspace FS
  dirEntries: Record<string, FileEntry[]>;
  expandedDirs: Record<string, boolean>;
  tabs: EditorTab[];
  activeTabPath: string | null;
  diffTab: DiffTab | null;
  selectionContext: EditorSelectionContext | null;

  // Git
  gitStatus: GitStatusResult | null;

  // Terminals
  ptys: PtyInfo[];
  activePtyId: string | null;

  // Agent / OpenCode
  adapters: AgentAdapterInfo[];
  agentMode: AgentMode;
  /** Models of every agent; each carries its adapterId. */
  models: AgentModelInfo[];
  /** The chosen model per agent. No entry means the agent's own default. */
  selectedModels: Record<string, ModelRef>;
  /** The agent the next new chat uses. A chat keeps its agent for its whole life. */
  draftAdapterId: string;
  /** How hard the agent should think. Mapped onto each model's own effort names when sending. */
  reasoningEffort: ReasoningEffortLevel;
  setReasoningEffort: (level: ReasoningEffortLevel) => void;
  agentSessions: AgentSessionSummary[];
  activeAgentSessionId: string | null;
  messagesBySession: Record<string, AgentMessage[]>;
  /** Prompts waiting for the agent to finish, per session. Sent in order. */
  queuedPrompts: Record<string, QueuedPrompt[]>;
  /** Sessions whose queue stopped after the user pressed stop. */
  queuePaused: Record<string, boolean>;
  pendingPermissions: AgentPermissionRequest[];
  /** Questions the agent asked through ask_user, waiting for the user. */
  pendingQuestions: AgentQuestionRequest[];
  agentError: string | null;

  // Actions
  connect: (params: {
    relayUrl: string;
    roomId: string;
    secret: string;
    mode: "pair" | "reconnect";
  }) => Promise<void>;
  restoreSession: () => Promise<boolean>;
  disconnect: () => void;

  setLeftPanel: (tab: LeftPanelTab) => void;
  toggleLeftPanel: () => void;
  toggleTerminal: () => void;
  toggleChat: () => void;
  setQuickOpenVisible: (visible: boolean) => void;

  loadDir: (dirPath: string) => Promise<void>;
  toggleDir: (dirPath: string) => Promise<void>;
  openFile: (filePath: string, opts?: { line?: number; column?: number }) => Promise<void>;
  updateTabContent: (filePath: string, content: string) => void;
  saveTab: (filePath: string) => Promise<void>;
  closeTab: (filePath: string) => void;
  setActiveTab: (filePath: string) => void;
  setSelectionContext: (ctx: EditorSelectionContext | null) => void;

  refreshGitStatus: () => Promise<void>;
  openGitDiff: (filePath: string, staged: boolean) => Promise<void>;
  closeDiffTab: () => void;

  spawnPty: () => Promise<void>;
  closePty: (ptyId: string) => Promise<void>;
  setActivePty: (ptyId: string) => void;

  refreshAgentState: () => Promise<void>;
  createAgentSession: (title?: string, adapterId?: string) => Promise<string | null>;
  /** Clear the open chat so the next message starts a new one with the chosen agent. */
  startNewChat: () => void;
  setDraftAdapter: (adapterId: string) => void;
  clearAgentError: () => void;
  /** Load (or reload) one agent's model list. */
  refreshModels: (adapterId: string) => Promise<void>;
  selectAgentSession: (sessionId: string) => Promise<void>;
  deleteAgentSession: (sessionId: string) => Promise<void>;
  renameAgentSession: (sessionId: string, title: string) => Promise<void>;
  /** Roll the active session (messages and file edits) back to before `messageId`. */
  revertAgentSession: (messageId: string) => Promise<void>;
  /** Undo the last checkpoint restore on the active session. */
  unrevertAgentSession: () => Promise<void>;
  sendAgentPrompt: (text: string, attachments: AgentContextAttachment[], sessionId?: string) => Promise<void>;
  /** Add a prompt to the active session's queue; it is sent when the agent is done. */
  queueAgentPrompt: (text: string, attachments: AgentContextAttachment[]) => void;
  removeQueuedPrompt: (sessionId: string, id: string) => void;
  /** Un-pause the queue and send its next prompt. */
  resumeAgentQueue: (sessionId: string) => void;
  abortAgentPrompt: () => Promise<void>;
  respondPermission: (permissionId: string, decision: "once" | "always" | "reject") => Promise<void>;
  /** Answer the agent's questions; leave `answers` out to dismiss them. */
  respondQuestion: (questionId: string, answers?: AgentQuestionAnswers) => Promise<void>;
  setAgentMode: (mode: AgentMode) => Promise<void>;
  /** Choose the model for the open chat's agent. */
  setSelectedModel: (model: ModelRef | null) => void;

  // Public port tunnels (cloudflared)
  tunnels: TunnelInfo[];
  cloudflaredAvailable: boolean | null;
  refreshTunnels: () => Promise<void>;
  startTunnel: (port: number, protocol?: TunnelProtocol) => Promise<TunnelInfo>;
  stopTunnel: (port: number) => Promise<void>;
}

export const useBrowcodeStore = create<BrowcodeState>((set, get) => ({
  transport: null,
  relayUrl: "",
  connectionState: { status: "idle" },
  sessionInfo: null,
  connectError: null,

  leftPanel: "files",
  showLeftPanel: true,
  showTerminal: true,
  showChat: true,
  appMode: readAppMode(),
  nightshift: {
    prompt: "",
    triggerMode: "adhoc",
    cronExpr: "0 23 * * *",
    channels: ["github"],
    blocks: [
      { id: "n1", template: "sonarqube-remediate", label: "SonarQube Fix", enabled: true },
      { id: "n2", template: "test-gen", label: "Test Gen", enabled: true },
      { id: "n3", template: "cve-patch", label: "CVE Patch", enabled: false },
      { id: "n4", template: "repo-audit", label: "Docs Audit", enabled: false },
      { id: "n5", template: "morning-report", label: "Morning Report", enabled: true },
    ],
    questions: [],
    answers: {},
    inspectorOpen: true,
    activeRun: null,
    feed: [],
  },
  agentPanel: readAgentPanel(),
  agentSidebarOpen: readStoredBool(AGENT_SIDEBAR_KEY, true),
  chatsDrawerOpen: false,
  shortcutsOpen: false,
  manageAgentsOpen: false,
  agentAuth: {},
  agentAuthError: null,
  agentLogins: {},
  providers: [],
  providersError: null,
  providerResult: null,
  quickOpenVisible: false,

  dirEntries: {},
  expandedDirs: { "": true },
  tabs: [],
  activeTabPath: null,
  diffTab: null,
  selectionContext: null,

  gitStatus: null,
  ptys: [],
  activePtyId: null,
  tunnels: [],
  cloudflaredAvailable: null,

  adapters: [],
  agentMode: "ask",
  models: [],
  selectedModels: {},
  draftAdapterId: readDraftAdapter(),
  reasoningEffort: readEffort(),
  setReasoningEffort(level) {
    saveEffort(level);
    set({ reasoningEffort: level });
  },
  agentSessions: [],
  activeAgentSessionId: null,
  messagesBySession: {},
  queuedPrompts: {},
  queuePaused: {},
  pendingPermissions: [],
  pendingQuestions: [],
  agentError: null,

  async connect({ relayUrl, roomId, secret, mode }) {
    const prev = get().transport;
    if (prev) prev.close("Replacing transport");

    saveRelayUrlPreference(relayUrl);
    set({ connectError: null, relayUrl });

    const transport = new BrowcodeClientTransport({
      relayUrl,
      roomId,
      secret,
      mode,
    });

    transport.onStateChange((connectionState) => {
      set({ connectionState });
    });

    bindTransportEvents(transport, get, set);

    set({ transport });

    try {
      await transport.connect();
      const info = await transport.rpc.call("session.info", {});
      set({ sessionInfo: info });
      saveReconnectSession({
        relayUrl,
        roomId,
        reconnectToken: info.reconnectToken,
        reconnectExpiresAt: info.reconnectExpiresAt,
        workspaceName: info.workspace.name,
      });

      await Promise.all([
        get().loadDir(""),
        get().refreshGitStatus(),
        get().refreshAgentState(),
      ]);
      void get().refreshTunnels().catch(() => {});
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      transport.close(msg);
      set({ connectError: msg, transport: null });
      throw err;
    }
  },

  async restoreSession() {
    if (get().transport && get().connectionState.status === "connected") {
      return true;
    }
    const saved = loadReconnectSession();
    if (!saved) return false;

    try {
      await get().connect({
        relayUrl: saved.relayUrl,
        roomId: saved.roomId,
        secret: saved.reconnectToken,
        mode: "reconnect",
      });
      return true;
    } catch {
      clearReconnectSession();
      return false;
    }
  },

  disconnect() {
    get().transport?.close("User disconnected");
    clearReconnectSession();
    set({
      transport: null,
      connectionState: { status: "idle" },
      sessionInfo: null,
      dirEntries: {},
      tabs: [],
      activeTabPath: null,
      diffTab: null,
      gitStatus: null,
      ptys: [],
      activePtyId: null,
      tunnels: [],
      cloudflaredAvailable: null,
      agentSessions: [],
      activeAgentSessionId: null,
      messagesBySession: {},
      queuedPrompts: {},
      queuePaused: {},
      pendingPermissions: [],
      pendingQuestions: [],
    });
  },

  setLeftPanel: (leftPanel) => set({ leftPanel, showLeftPanel: true }),
  toggleLeftPanel: () => set((s) => ({ showLeftPanel: !s.showLeftPanel })),
  toggleTerminal: () => set((s) => ({ showTerminal: !s.showTerminal })),
  toggleChat: () => set((s) => ({ showChat: !s.showChat })),
  setAgentSidebarOpen(open) {
    try {
      localStorage.setItem(AGENT_SIDEBAR_KEY, String(open));
    } catch {
      // Storage can be blocked; the state still applies for this page load.
    }
    set({ agentSidebarOpen: open });
  },
  setChatsDrawerOpen: (open) => set({ chatsDrawerOpen: open }),
  setShortcutsOpen: (open) => set({ shortcutsOpen: open }),
  setManageAgentsOpen: (open) => set({ manageAgentsOpen: open }),
  async loadAgentAuth() {
    const transport = get().transport;
    if (!transport) return;
    try {
      const res = await transport.rpc.call("agent.auth.status", {});
      set({ agentAuth: Object.fromEntries(res.agents.map((a) => [a.adapterId, a])), agentAuthError: null });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      set({
        agentAuthError: /unknown rpc method|METHOD_NOT_FOUND/i.test(message)
          ? "The Browcode daemon on your machine is older than this page. Restart it to manage agents."
          : message,
      });
    }
  },
  async loadProviders() {
    const transport = get().transport;
    if (!transport) return;
    try {
      const res = await transport.rpc.call("agent.providers.list", { adapterId: "opencode" }, MODELS_TIMEOUT_MS);
      set({ providers: res.providers, providersError: null });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      set({
        providersError: /unknown rpc method|METHOD_NOT_FOUND/i.test(message)
          ? "The Browcode daemon on your machine is older than this page. Restart it to manage models."
          : message,
      });
    }
  },
  async connectProviderKey(providerId, apiKey) {
    const transport = get().transport;
    if (!transport) return;
    await transport.rpc.call("agent.providers.connectKey", { adapterId: "opencode", providerId, apiKey }, MODELS_TIMEOUT_MS);
    await Promise.all([get().loadProviders(), get().refreshModels("opencode")]);
  },
  async startProviderOAuth(providerId, method) {
    const transport = get().transport;
    if (!transport) throw new Error("Not connected.");
    return transport.rpc.call("agent.providers.oauthStart", { adapterId: "opencode", providerId, method }, MODELS_TIMEOUT_MS);
  },
  async submitProviderOAuth(providerId, method, code) {
    const transport = get().transport;
    if (!transport) return;
    await transport.rpc.call("agent.providers.oauthSubmit", { adapterId: "opencode", providerId, method, code }, MODELS_TIMEOUT_MS);
    set({ providerResult: { providerId, ok: true, at: Date.now() } });
    await Promise.all([get().loadProviders(), get().refreshModels("opencode")]);
  },  async startAgentLogin(adapterId, methodId) {
    const transport = get().transport;
    if (!transport) return;
    const info = await transport.rpc.call("agent.auth.loginStart", { adapterId, methodId });
    // Keep what the program prints so the terminal can show it even if it mounts a moment later.
    loginBacklog.set(info.ptyId, "");
    const unsub = subscribePtyData(info.ptyId, (data) => {
      loginBacklog.set(info.ptyId, (loginBacklog.get(info.ptyId) ?? "").concat(data).slice(-65536));
    });
    loginUnsubs.set(info.ptyId, unsub);
    set((s) => ({ agentLogins: { ...s.agentLogins, [adapterId]: { ptyId: info.ptyId, state: "running" } } }));
  },
  async cancelAgentLogin(adapterId) {
    const transport = get().transport;
    const login = get().agentLogins[adapterId];
    if (!transport || !login) return;
    if (login.state === "running") await transport.rpc.call("pty.kill", { ptyId: login.ptyId }).catch(() => {});
    loginUnsubs.get(login.ptyId)?.();
    loginUnsubs.delete(login.ptyId);
    loginBacklog.delete(login.ptyId);
    set((s) => {
      const { [adapterId]: _gone, ...rest } = s.agentLogins;
      return { agentLogins: rest };
    });
  },
  async signOutAgent(adapterId) {
    const transport = get().transport;
    if (!transport) return;
    const status = await transport.rpc.call("agent.auth.logout", { adapterId });
    set((s) => ({ agentAuth: { ...s.agentAuth, [adapterId]: status } }));
    await get().refreshAgentState();
  },
  async saveAgentApiKey(adapterId, apiKey) {
    const transport = get().transport;
    if (!transport) return;
    const status = await transport.rpc.call("agent.auth.setApiKey", { adapterId, apiKey });
    set((s) => ({ agentAuth: { ...s.agentAuth, [adapterId]: status } }));
    // The agent restarted with the new key, so its availability and models may have changed.
    await get().refreshAgentState();
  },
  async removeAgentApiKey(adapterId) {
    const transport = get().transport;
    if (!transport) return;
    const status = await transport.rpc.call("agent.auth.clearApiKey", { adapterId });
    set((s) => ({ agentAuth: { ...s.agentAuth, [adapterId]: status } }));
    await get().refreshAgentState();
  },
  setAgentPanel(patch) {
    const next = { ...get().agentPanel, ...patch };
    try {
      localStorage.setItem(AGENT_PANEL_KEY, JSON.stringify(next));
    } catch {
      // Storage can be blocked; the panel state still applies for this page load.
    }
    set({ agentPanel: next });
  },
  setAppMode(mode) {
    try {
      localStorage.setItem(APP_MODE_KEY, mode);
    } catch {
      // Storage can be blocked; the mode still applies for this page load.
    }
    set({ appMode: mode });
  },
  setNightShift(patch) {
    set((s) => ({ nightshift: { ...s.nightshift, ...patch } }));
  },
  pushNightShiftLog(agent, message) {
    const time = new Date().toLocaleTimeString([], {
      hour12: false,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    set((s) => ({
      nightshift: {
        ...s.nightshift,
        feed: [
          { id: `${Date.now()}-${Math.random()}`, time, agent, message },
          ...s.nightshift.feed.slice(0, 59),
        ],
      },
    }));
  },
  setQuickOpenVisible: (quickOpenVisible) => set({ quickOpenVisible }),

  async loadDir(dirPath) {
    const transport = get().transport;
    if (!transport) return;
    const res = await transport.rpc.call("fs.listDir", { path: dirPath });
    set((s) => ({
      dirEntries: { ...s.dirEntries, [dirPath]: res.entries },
    }));
  },

  async toggleDir(dirPath) {
    const isExpanded = Boolean(get().expandedDirs[dirPath]);
    if (isExpanded) {
      set((s) => ({
        expandedDirs: { ...s.expandedDirs, [dirPath]: false },
      }));
      return;
    }
    set((s) => ({
      expandedDirs: { ...s.expandedDirs, [dirPath]: true },
    }));
    if (!get().dirEntries[dirPath]) {
      await get().loadDir(dirPath);
    }
  },

  async openFile(filePath, opts) {
    const transport = get().transport;
    if (!transport) return;

    const existing = get().tabs.find((t) => t.path === filePath);
    if (existing) {
      set((s) => ({
        diffTab: null,
        activeTabPath: filePath,
        tabs: s.tabs.map((t) =>
          t.path === filePath
            ? { ...t, revealLine: opts?.line, revealColumn: opts?.column }
            : t,
        ),
      }));
      return;
    }

    const info = mediaInfo(filePath);
    if (info) {
      const st = await transport.rpc.call("fs.stat", { path: filePath });
      const tooLarge = st.size > MAX_MEDIA_BYTES;
      const file = tooLarge
        ? null
        : await transport.rpc.call("fs.readFile", { path: filePath, encoding: "base64", maxBytes: MAX_MEDIA_BYTES });
      const mediaTab: EditorTab = {
        path: st.path,
        name: baseName(st.path),
        content: "",
        savedContent: "",
        mtimeMs: st.mtimeMs,
        isBinary: true,
        truncated: false,
        media: { kind: info.kind, mime: info.mime, size: st.size, base64: file?.content },
        dirty: false,
      };
      set((s) => ({ diffTab: null, tabs: [...s.tabs, mediaTab], activeTabPath: st.path }));
      return;
    }

    const res = await transport.rpc.call("fs.readFile", { path: filePath });
    const tab: EditorTab = {
      path: res.path,
      name: baseName(res.path),
      content: res.content,
      savedContent: res.content,
      mtimeMs: res.mtimeMs,
      isBinary: res.isBinary,
      truncated: res.truncated,
      dirty: false,
      revealLine: opts?.line,
      revealColumn: opts?.column,
    };

    set((s) => ({
      diffTab: null,
      tabs: [...s.tabs, tab],
      activeTabPath: res.path,
    }));
  },

  updateTabContent(filePath, content) {
    set((s) => ({
      tabs: s.tabs.map((t) =>
        t.path === filePath
          ? { ...t, content, dirty: content !== t.savedContent }
          : t,
      ),
    }));
  },

  async saveTab(filePath) {
    const transport = get().transport;
    const tab = get().tabs.find((t) => t.path === filePath);
    if (!transport || !tab) return;

    const res = await transport.rpc.call("fs.writeFile", {
      path: tab.path,
      content: tab.content,
      expectedMtimeMs: tab.mtimeMs,
    });

    set((s) => ({
      tabs: s.tabs.map((t) =>
        t.path === filePath
          ? { ...t, savedContent: t.content, mtimeMs: res.mtimeMs, dirty: false }
          : t,
      ),
    }));
  },

  closeTab(filePath) {
    set((s) => {
      const next = s.tabs.filter((t) => t.path !== filePath);
      const nextActive =
        s.activeTabPath === filePath
          ? next[next.length - 1]?.path ?? null
          : s.activeTabPath;
      return { tabs: next, activeTabPath: nextActive };
    });
  },

  setActiveTab: (activeTabPath) => set({ activeTabPath, diffTab: null }),
  setSelectionContext: (selectionContext) => set({ selectionContext }),

  async refreshGitStatus() {
    const transport = get().transport;
    if (!transport) return;
    const gitStatus = await transport.rpc.call("git.status", {});
    set({ gitStatus });
  },

  async openGitDiff(filePath, staged) {
    const transport = get().transport;
    if (!transport) return;
    const diff = await transport.rpc.call("git.diff", { path: filePath, staged });
    set({
      diffTab: {
        path: diff.path,
        staged,
        originalContent: diff.originalContent,
        modifiedContent: diff.modifiedContent,
      },
    });
  },

  closeDiffTab: () => set({ diffTab: null }),

  async spawnPty() {
    const transport = get().transport;
    if (!transport) return;
    const info = await transport.rpc.call("pty.spawn", { cols: 100, rows: 24 });
    set((s) => ({
      ptys: [...s.ptys, info],
      activePtyId: info.ptyId,
      showTerminal: true,
    }));
  },

  async closePty(ptyId) {
    const transport = get().transport;
    if (transport) {
      await transport.rpc.call("pty.kill", { ptyId }).catch(() => {});
    }
    set((s) => {
      const next = s.ptys.filter((p) => p.ptyId !== ptyId);
      const nextActive =
        s.activePtyId === ptyId ? next[next.length - 1]?.ptyId ?? null : s.activePtyId;
      return { ptys: next, activePtyId: nextActive };
    });
  },

  setActivePty: (activePtyId) => set({ activePtyId }),

  async refreshTunnels() {
    const transport = get().transport;
    if (!transport) return;
    const res = await transport.rpc.call("tunnel.list", {});
    set({ cloudflaredAvailable: res.available, tunnels: res.tunnels });
  },

  async startTunnel(port, protocol = "http") {
    const transport = get().transport;
    if (!transport) throw new Error("Not connected");
    const info = await transport.rpc.call("tunnel.start", { port, protocol }, 25_000);
    set((s) => ({
      cloudflaredAvailable: true,
      tunnels: [...s.tunnels.filter((t) => t.port !== info.port), info].sort(
        (a, b) => a.port - b.port,
      ),
    }));
    return info;
  },

  async stopTunnel(port) {
    const transport = get().transport;
    if (!transport) return;
    await transport.rpc.call("tunnel.stop", { port });
    set((s) => ({
      tunnels: s.tunnels.filter((t) => t.port !== port),
    }));
  },

  async refreshAgentState() {
    const transport = get().transport;
    if (!transport) return;

    const adapterRes = await transport.rpc.call("agent.adapters.list", {});
    set({
      adapters: adapterRes.adapters,
      agentMode: adapterRes.mode,
      agentError: null,
    });
    // Sign-in state decides which agents the picker offers, so read it with the agent list.
    void get().loadAgentAuth();

    const ready = adapterRes.adapters.filter((a) => a.available);
    if (ready.length === 0) return;

    // Each agent lists its own chats and models; one failing agent does not hide the others.
    // Models and chats load separately per agent, so a slow model list (OpenCode fetches its
    // provider catalogue on first start) cannot take the chats down with it, or the other way round.
    const [modelResults, sessionResults] = await Promise.all([
      Promise.allSettled(ready.map((a) => transport.rpc.call("agent.models.list", { adapterId: a.id }, MODELS_TIMEOUT_MS))),
      Promise.allSettled(ready.map((a) => transport.rpc.call("agent.sessions.list", { adapterId: a.id }))),
    ]);
    const models: AgentModelInfo[] = [];
    const allSessions: AgentSessionSummary[] = [];
    const errors: string[] = [];
    const reason = (r: PromiseRejectedResult) => (r.reason instanceof Error ? r.reason.message : String(r.reason));
    ready.forEach((a, i) => {
      const m = modelResults[i]!;
      if (m.status === "fulfilled") models.push(...m.value.models.map((x) => ({ ...x, adapterId: x.adapterId ?? a.id })));
      else errors.push(`${a.displayName} models: ${reason(m)}`);
      const s = sessionResults[i]!;
      if (s.status === "fulfilled") allSessions.push(...s.value.sessions);
      else errors.push(`${a.displayName} chats: ${reason(s)}`);
    });

    const sessions = allSessions.sort((a, b) => b.updatedAt - a.updatedAt);
    const currentId = get().activeAgentSessionId;
    const nextActiveId =
      currentId && sessions.some((s) => s.id === currentId) ? currentId : (sessions[0]?.id ?? null);

    set((s) => {
      const selectedModels = { ...s.selectedModels };
      // OpenCode needs a model on every prompt; ACP agents use their own default until one is picked.
      const openCodeModel = models.find((m) => m.adapterId === "opencode");
      if (!selectedModels.opencode && openCodeModel) {
        selectedModels.opencode = { providerId: openCodeModel.providerId, modelId: openCodeModel.modelId };
      }
      return {
        models,
        selectedModels,
        agentSessions: sessions,
        activeAgentSessionId: nextActiveId,
        agentError: errors.length > 0 ? errors.join("\n") : null,
      };
    });

    if (nextActiveId) {
      await get()
        .selectAgentSession(nextActiveId)
        .catch((err) => set({ agentError: err instanceof Error ? err.message : String(err) }));
    }
  },

  startNewChat: () => set({ activeAgentSessionId: null, agentError: null }),

  clearAgentError: () => set({ agentError: null }),

  async refreshModels(adapterId) {
    const transport = get().transport;
    if (!transport) return;
    try {
      const res = await transport.rpc.call("agent.models.list", { adapterId }, MODELS_TIMEOUT_MS);
      set((s) => {
        const models = [
          ...s.models.filter((m) => (m.adapterId ?? "opencode") !== adapterId),
          ...res.models.map((m) => ({ ...m, adapterId: m.adapterId ?? adapterId })),
        ];
        const selectedModels = { ...s.selectedModels };
        const first = res.models[0];
        if (adapterId === "opencode" && !selectedModels.opencode && first) {
          selectedModels.opencode = { providerId: first.providerId, modelId: first.modelId };
        }
        return { models, selectedModels };
      });
    } catch (err) {
      set({ agentError: err instanceof Error ? err.message : String(err) });
    }
  },

  setDraftAdapter(adapterId) {
    try {
      localStorage.setItem(AGENT_ADAPTER_KEY, adapterId);
    } catch {
      // storage unavailable
    }
    set({ draftAdapterId: adapterId });
  },

  async createAgentSession(title, adapterId) {
    const transport = get().transport;
    if (!transport) return null;
    const agent = adapterId ?? get().draftAdapterId;
    const session = await transport.rpc.call("agent.sessions.create", {
      adapterId: agent,
      title,
    });
    // ACP agents report their models once a chat exists.
    if (agent !== "opencode") {
      void transport.rpc
        .call("agent.models.list", { adapterId: agent })
        .then((res) =>
          set((s) => ({
            models: [
              ...s.models.filter((m) => m.adapterId !== agent),
              ...res.models.map((m) => ({ ...m, adapterId: m.adapterId ?? agent })),
            ],
          })),
        )
        .catch(() => {});
    }
    set((s) => ({
      agentSessions: [session, ...s.agentSessions.filter((x) => x.id !== session.id)],
      activeAgentSessionId: session.id,
      messagesBySession: { ...s.messagesBySession, [session.id]: [] },
      agentError: null,
    }));
    return session.id;
  },

  async selectAgentSession(sessionId) {
    const transport = get().transport;
    if (!transport) return;
    set({ activeAgentSessionId: sessionId });
    const history = await transport.rpc.call("agent.sessions.get", {
      adapterId: adapterOfSession(get(), sessionId),
      sessionId,
    });
    set((s) => ({
      messagesBySession: { ...s.messagesBySession, [sessionId]: history.messages },
      agentSessions: s.agentSessions.map((x) => (x.id === sessionId ? history.session : x)),
    }));
  },

  async revertAgentSession(messageId) {
    const transport = get().transport;
    const sessionId = get().activeAgentSessionId;
    if (!transport || !sessionId) return;
    try {
      const session = await transport.rpc.call("agent.sessions.revert", {
        adapterId: adapterOfSession(get(), sessionId),
        sessionId,
        messageId,
      });
      set((s) => ({
        agentError: null,
        agentSessions: s.agentSessions.map((x) => (x.id === session.id ? session : x)),
      }));
    } catch (err) {
      set({ agentError: err instanceof Error ? err.message : String(err) });
    }
  },

  async unrevertAgentSession() {
    const transport = get().transport;
    const sessionId = get().activeAgentSessionId;
    if (!transport || !sessionId) return;
    try {
      const session = await transport.rpc.call("agent.sessions.unrevert", {
        adapterId: adapterOfSession(get(), sessionId),
        sessionId,
      });
      set((s) => ({
        agentError: null,
        agentSessions: s.agentSessions.map((x) => (x.id === session.id ? session : x)),
      }));
    } catch (err) {
      set({ agentError: err instanceof Error ? err.message : String(err) });
    }
  },

  async renameAgentSession(sessionId, title) {
    const transport = get().transport;
    const trimmed = title.trim();
    if (!transport || !trimmed) return;
    const previous = get().agentSessions.find((x) => x.id === sessionId)?.title;
    // Show the new name at once; put the old one back only if the agent refuses it.
    set((s) => ({ agentSessions: s.agentSessions.map((x) => (x.id === sessionId ? { ...x, title: trimmed } : x)) }));
    try {
      const updated = await transport.rpc.call("agent.sessions.rename", {
        adapterId: adapterOfSession(get(), sessionId),
        sessionId,
        title: trimmed,
      });
      set((s) => ({ agentSessions: s.agentSessions.map((x) => (x.id === sessionId ? { ...x, ...updated } : x)) }));
    } catch (err) {
      set((s) => ({
        agentError: `Could not rename the chat: ${err instanceof Error ? err.message : String(err)}`,
        agentSessions: s.agentSessions.map((x) => (x.id === sessionId && previous ? { ...x, title: previous } : x)),
      }));
    }
  },

  async deleteAgentSession(sessionId) {
    const transport = get().transport;
    if (!transport) return;
    await transport.rpc.call("agent.sessions.delete", {
      adapterId: adapterOfSession(get(), sessionId),
      sessionId,
    });
    set((s) => {
      const next = s.agentSessions.filter((x) => x.id !== sessionId);
      const nextActive =
        s.activeAgentSessionId === sessionId ? next[0]?.id ?? null : s.activeAgentSessionId;
      return { agentSessions: next, activeAgentSessionId: nextActive };
    });
  },

  async sendAgentPrompt(text, attachments, targetSessionId) {
    const transport = get().transport;
    if (!transport) return;

    let sessionId = targetSessionId ?? get().activeAgentSessionId;
    if (!sessionId) {
      try {
        sessionId = await get().createAgentSession("New Chat");
      } catch (err) {
        // Starting the agent can fail (not installed, not signed in); show why.
        set({ agentError: err instanceof Error ? err.message : String(err) });
        return;
      }
    }
    if (!sessionId) return;

    // Optimistic local user message until SSE stream reconciles
    const optimisticId = `local_${Date.now()}`;
    const userMsg: AgentMessage = {
      id: optimisticId,
      sessionId,
      role: "user",
      createdAt: Date.now(),
      parts: [{ partType: "text", partId: `${optimisticId}_text`, text }],
      attachments: attachments.length > 0 ? attachments : undefined,
    };

    set((s) => {
      // A new prompt after a checkpoint restore discards the reverted messages.
      let current = s.messagesBySession[sessionId] ?? [];
      const revertId = s.agentSessions.find((x) => x.id === sessionId)?.revertMessageId;
      if (revertId) {
        const cut = current.findIndex((m) => m.id === revertId);
        if (cut >= 0) current = current.slice(0, cut);
      }
      return {
        agentError: null,
        agentSessions: s.agentSessions.map((x) =>
          x.id === sessionId ? { ...x, revertMessageId: undefined } : x,
        ),
        messagesBySession: { ...s.messagesBySession, [sessionId]: [...current, userMsg] },
      };
    });

    try {
      const adapterId = adapterOfSession(get(), sessionId);
      const modelRef = get().selectedModels[adapterId];
      const model = get().models.find(
        (m) =>
          (m.adapterId ?? "opencode") === adapterId &&
          m.providerId === modelRef?.providerId &&
          m.modelId === modelRef?.modelId,
      );
      await transport.rpc.call("agent.prompt.send", {
        adapterId,
        sessionId,
        text,
        model: modelRef,
        // ACP agents set effort per chat, not per model, so any of their models carries the list.
        effort: pickEffort(
          get().reasoningEffort,
          (model ?? get().models.find((m) => (m.adapterId ?? "opencode") === adapterId && adapterId !== "opencode"))?.efforts,
        ),
        attachments,
      });
    } catch (err) {
      set({ agentError: err instanceof Error ? err.message : String(err) });
    }
  },

  queueAgentPrompt(text, attachments) {
    const sessionId = get().activeAgentSessionId;
    if (!sessionId) return;
    const item: QueuedPrompt = { id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, text, attachments };
    set((s) => ({ queuedPrompts: { ...s.queuedPrompts, [sessionId]: [...(s.queuedPrompts[sessionId] ?? []), item] } }));
  },

  removeQueuedPrompt(sessionId, id) {
    set((s) => ({
      queuedPrompts: { ...s.queuedPrompts, [sessionId]: (s.queuedPrompts[sessionId] ?? []).filter((q) => q.id !== id) },
    }));
  },

  resumeAgentQueue(sessionId) {
    set((s) => ({ queuePaused: { ...s.queuePaused, [sessionId]: false } }));
    if (get().agentSessions.find((x) => x.id === sessionId)?.status === "idle") dispatchNextQueued(get, set, sessionId);
  },

  async abortAgentPrompt() {
    const transport = get().transport;
    const sessionId = get().activeAgentSessionId;
    if (!transport || !sessionId) return;
    // Stopping pauses the queue so the next prompt does not start by itself.
    if ((get().queuedPrompts[sessionId]?.length ?? 0) > 0) {
      set((s) => ({ queuePaused: { ...s.queuePaused, [sessionId]: true } }));
    }
    await transport.rpc.call("agent.prompt.abort", {
      adapterId: adapterOfSession(get(), sessionId),
      sessionId,
    });
  },

  async respondPermission(permissionId, decision) {
    const transport = get().transport;
    const perm = get().pendingPermissions.find((p) => p.permissionId === permissionId);
    if (!transport || !perm) return;

    await transport.rpc.call("agent.permission.respond", {
      adapterId: perm.adapterId,
      sessionId: perm.sessionId,
      permissionId,
      decision,
    });
    set((s) => ({
      pendingPermissions: s.pendingPermissions.filter((p) => p.permissionId !== permissionId),
    }));
  },

  async respondQuestion(questionId, answers) {
    const transport = get().transport;
    const ask = get().pendingQuestions.find((q) => q.questionId === questionId);
    if (!transport || !ask) return;

    await transport.rpc.call("agent.question.respond", {
      adapterId: ask.adapterId,
      sessionId: ask.sessionId,
      questionId,
      ...(answers ? { answers } : {}),
    });
    set((s) => ({ pendingQuestions: s.pendingQuestions.filter((q) => q.questionId !== questionId) }));
  },

  async setAgentMode(mode) {
    const transport = get().transport;
    if (!transport) return;
    const res = await transport.rpc.call("agent.config.setMode", {
      adapterId: activeAdapterIdOf(get()),
      mode,
    });
    set({ agentMode: res.mode });
  },

  setSelectedModel: (model) =>
    set((s) => {
      const adapterId = activeAdapterIdOf(s);
      const selectedModels = { ...s.selectedModels };
      if (model) selectedModels[adapterId] = model;
      else delete selectedModels[adapterId];
      return { selectedModels };
    }),
}));

function bindTransportEvents(
  transport: BrowcodeClientTransport,
  get: () => BrowcodeState,
  set: (fn: Partial<BrowcodeState> | ((s: BrowcodeState) => Partial<BrowcodeState>)) => void,
) {
  transport.rpc.onEvent("fs.watchEvents", ({ events }) => {
    const parentDirs = new Set<string>();
    const openTabPaths = new Set(get().tabs.filter((t) => !t.dirty).map((t) => t.path));
    const changedOpenPaths = new Set<string>();

    for (const ev of events) {
      const idx = ev.path.lastIndexOf("/");
      parentDirs.add(idx >= 0 ? ev.path.slice(0, idx) : "");
      if (ev.kind === "change" && openTabPaths.has(ev.path)) {
        changedOpenPaths.add(ev.path);
      }
    }

    for (const dir of parentDirs) {
      if (get().expandedDirs[dir]) {
        void get().loadDir(dir);
      }
    }
    for (const filePath of changedOpenPaths) {
      void transport.rpc
        .call("fs.readFile", { path: filePath })
        .then((res) => {
          set((s) => ({
            tabs: s.tabs.map((t) =>
              t.path === filePath && !t.dirty
                ? { ...t, content: res.content, savedContent: res.content, mtimeMs: res.mtimeMs }
                : t,
            ),
          }));
        })
        .catch(() => {});
    }
  });

  transport.rpc.onEvent("git.statusChanged", (gitStatus) => {
    set({ gitStatus });
  });

  transport.rpc.onEvent("session.stateChanged", (workspace) => {
    set((s) => ({
      sessionInfo: s.sessionInfo ? { ...s.sessionInfo, workspace } : s.sessionInfo,
      dirEntries: {},
      expandedDirs: { "": true },
      tabs: [],
      activeTabPath: null,
      diffTab: null,
    }));
    void get().loadDir("");
    void get().refreshGitStatus();
    void get().refreshAgentState();
  });

  transport.rpc.onEvent("pty.data", ({ ptyId, data }) => {
    const setForPty = ptyListeners.get(ptyId);
    if (setForPty) {
      for (const listener of setForPty) listener(data);
    }
  });

  transport.rpc.onEvent("pty.exit", ({ ptyId }) => {
    set((s) => ({
      ptys: s.ptys.filter((p) => p.ptyId !== ptyId),
      activePtyId:
        s.activePtyId === ptyId
          ? s.ptys.filter((p) => p.ptyId !== ptyId).at(-1)?.ptyId ?? null
          : s.activePtyId,
    }));
  });

  transport.rpc.onEvent("tunnel.updated", (tunnel) => {
    set((s) => ({
      tunnels:
        tunnel.status === "stopped"
          ? s.tunnels.filter((t) => t.port !== tunnel.port)
          : [...s.tunnels.filter((t) => t.port !== tunnel.port), tunnel].sort(
              (a, b) => a.port - b.port,
            ),
    }));
  });

  transport.rpc.onEvent("workflow.stepUpdated", (ev) => {
    const activeRun = get().nightshift.activeRun;
    if (!activeRun || ev.runId !== activeRun.runId) return;
    if (ev.taskId !== "run") {
      get().pushNightShiftLog(
        "Omega",
        `${ev.taskId} ${ev.status === "[/]" ? "started" : ev.status === "[x]" ? "completed" : ev.status}${
          ev.retryCount > 0 ? ` (retry ${ev.retryCount})` : ""
        }`,
      );
    }
    void transport.rpc.call("workflow.status", { runId: ev.runId }).then((res) => {
      set((s) => ({
        nightshift: {
          ...s.nightshift,
          activeRun: s.nightshift.activeRun
            ? {
                ...s.nightshift.activeRun,
                status: res.manifest.status,
                prMode: res.manifest.prMode,
                tasks: res.tasks as NightShiftTask[],
              }
            : null,
        },
      }));
    });
  });

  transport.rpc.onEvent("sonarqube.gateEvaluated", (ev) => {
    const activeRun = get().nightshift.activeRun;
    if (!activeRun || ev.runId !== activeRun.runId) return;
    get().pushNightShiftLog("SonarQube", `Quality Gate ${ev.gateStatus} (${ev.issueCount} issues)`);
    set((s) => ({
      nightshift: {
        ...s.nightshift,
        activeRun: s.nightshift.activeRun
          ? { ...s.nightshift.activeRun, gateStatus: ev.gateStatus }
          : null,
      },
    }));
  });

  transport.rpc.onEvent("state.fileChanged", (ev) => {
    const activeRun = get().nightshift.activeRun;
    if (!activeRun || (ev.runId !== activeRun.runId && ev.runId !== "global")) return;
    get().pushNightShiftLog("StateFS", ev.path);
  });

  transport.rpc.onEvent("agent.session.updated", (session) => {
    set((s) => ({
      agentSessions: [session, ...s.agentSessions.filter((x) => x.id !== session.id)].sort(
        (a, b) => b.updatedAt - a.updatedAt,
      ),
    }));
  });

  transport.rpc.onEvent("agent.status", ({ sessionId, status, error }) => {
    const previous = get().agentSessions.find((sess) => sess.id === sessionId)?.status;
    set((s) => ({
      agentError: error ?? s.agentError,
      agentSessions: s.agentSessions.map((sess) =>
        sess.id === sessionId ? { ...sess, status } : sess,
      ),
    }));
    // The turn just finished: start the next queued prompt (unless stopped or errored).
    if (status === "idle" && (previous === "running" || previous === "waiting_permission")) {
      if (!get().queuePaused[sessionId]) dispatchNextQueued(get, set, sessionId);
    }
  });

  transport.rpc.onEvent("agent.mode.changed", ({ mode }) => {
    set({ agentMode: mode });
  });

  transport.rpc.onEvent("agent.permission.requested", (perm) => {
    set((s) => ({
      pendingPermissions: [
        ...s.pendingPermissions.filter((p) => p.permissionId !== perm.permissionId),
        perm,
      ],
    }));
  });

  transport.rpc.onEvent("agent.providers.changed", ({ providerId, ok, error }) => {
    set({ providerResult: { providerId, ok, ...(error ? { error } : {}), at: Date.now() } });
    void get().loadProviders();
    if (ok) void get().refreshModels("opencode");
  });

  transport.rpc.onEvent("agent.login.finished", ({ adapterId, ptyId, ok }) => {
    loginUnsubs.get(ptyId)?.();
    loginUnsubs.delete(ptyId);
    set((s) => ({
      agentLogins: { ...s.agentLogins, [adapterId]: { ptyId, state: ok ? "done" : "failed" } },
    }));
    void get().loadAgentAuth();
    void get().refreshAgentState();
  });

  transport.rpc.onEvent("agent.question.requested", (ask) => {
    set((s) => ({
      pendingQuestions: [...s.pendingQuestions.filter((q) => q.questionId !== ask.questionId), ask],
    }));
  });

  transport.rpc.onEvent("agent.question.resolved", ({ questionId }) => {
    set((s) => ({ pendingQuestions: s.pendingQuestions.filter((q) => q.questionId !== questionId) }));
  });

  transport.rpc.onEvent("agent.message.delta", (ev) => {
    set((s) => {
      const existing = s.messagesBySession[ev.sessionId] ?? [];
      // Remove optimistic user message if OpenCode echoes user prompt back,
      // carrying its attachments onto the echoed message (the echo is text-only).
      const locals = ev.role === "user" ? existing.filter((m) => m.id.startsWith("local_")) : [];
      const carried = locals.find((m) => m.attachments?.length)?.attachments;
      const filtered =
        ev.role === "user"
          ? existing.filter((m) => !m.id.startsWith("local_"))
          : existing;
      const msgIdx = filtered.findIndex((m) => m.id === ev.messageId);
      const nextMsgs = [...filtered];

      if (msgIdx < 0) {
        nextMsgs.push({
          id: ev.messageId,
          sessionId: ev.sessionId,
          role: ev.role,
          createdAt: Date.now(),
          attachments: ev.role === "user" ? carried : undefined,
          parts: [
            {
              partType: ev.partType,
              partId: ev.partId,
              text: ev.fullText ?? ev.delta,
            },
          ],
        });
      } else {
        const msg = nextMsgs[msgIdx]!;
        const partIdx = msg.parts.findIndex(
          (p) => (p.partType === "text" || p.partType === "reasoning") && p.partId === ev.partId,
        );
        const nextParts = [...msg.parts];
        if (partIdx < 0) {
          nextParts.push({
            partType: ev.partType,
            partId: ev.partId,
            text: ev.fullText ?? ev.delta,
          });
        } else {
          const prevPart = nextParts[partIdx]!;
          if (prevPart.partType === "text" || prevPart.partType === "reasoning") {
            nextParts[partIdx] = {
              ...prevPart,
              text: ev.fullText ?? prevPart.text + ev.delta,
            };
          }
        }
        nextMsgs[msgIdx] = { ...msg, parts: nextParts, attachments: msg.attachments ?? (ev.role === "user" ? carried : undefined) };
      }

      return {
        messagesBySession: { ...s.messagesBySession, [ev.sessionId]: nextMsgs },
      };
    });
  });

  transport.rpc.onEvent("agent.message.updated", (ev) => {
    set((s) => {
      const existing = s.messagesBySession[ev.sessionId] ?? [];
      const idx = existing.findIndex((m) => m.id === ev.messageId);
      const meta = {
        createdAt: ev.createdAt,
        ...(ev.usage ? { usage: ev.usage } : {}),
        ...(ev.providerId ? { providerId: ev.providerId } : {}),
        ...(ev.modelId ? { modelId: ev.modelId } : {}),
      };
      let next: AgentMessage[];
      if (idx >= 0) {
        next = [...existing];
        next[idx] = { ...existing[idx]!, ...meta };
      } else if (ev.role === "assistant") {
        next = [
          ...existing,
          { id: ev.messageId, sessionId: ev.sessionId, role: ev.role, parts: [], ...meta },
        ];
      } else {
        return {};
      }
      return { messagesBySession: { ...s.messagesBySession, [ev.sessionId]: next } };
    });
  });

  transport.rpc.onEvent("agent.tool.updated", (ev) => {
    set((s) => {
      const existing = s.messagesBySession[ev.sessionId] ?? [];
      const msgIdx = existing.findIndex((m) => m.id === ev.messageId);
      const nextMsgs = [...existing];

      if (msgIdx < 0) {
        nextMsgs.push({
          id: ev.messageId,
          sessionId: ev.sessionId,
          role: "assistant",
          createdAt: Date.now(),
          parts: [ev.part],
        });
      } else {
        const msg = nextMsgs[msgIdx]!;
        const partIdx = msg.parts.findIndex(
          (p) => p.partType === "tool" && p.callId === ev.part.callId,
        );
        const nextParts = [...msg.parts];
        if (partIdx < 0) {
          nextParts.push(ev.part);
        } else {
          nextParts[partIdx] = ev.part;
        }
        nextMsgs[msgIdx] = { ...msg, parts: nextParts };
      }

      return {
        messagesBySession: { ...s.messagesBySession, [ev.sessionId]: nextMsgs },
      };
    });
  });
}
