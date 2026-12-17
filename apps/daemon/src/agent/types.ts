import type {
  AgentAuthStatus,
  AgentCapabilities,
  AgentMessage,
  AgentMode,
  AgentModelInfo,
  AgentProviderInfo,
  AgentPermissionRequest,
  AgentPromptSendParams,
  AgentQuestionAnswers,
  AgentQuestionRequest,
  AgentSessionSummary,
  AgentToolCallPart,
  EventPayload,
} from "@nightshift/protocol";

export type NormalizedAgentEvent =
  | { topic: "agent.session.updated"; payload: AgentSessionSummary }
  | { topic: "agent.message.delta"; payload: EventPayload<"agent.message.delta"> }
  | { topic: "agent.message.updated"; payload: EventPayload<"agent.message.updated"> }
  | {
      topic: "agent.tool.updated";
      payload: {
        adapterId: string;
        sessionId: string;
        messageId: string;
        part: AgentToolCallPart;
      };
    }
  | { topic: "agent.permission.requested"; payload: AgentPermissionRequest }
  | { topic: "agent.question.requested"; payload: AgentQuestionRequest }
  | { topic: "agent.question.resolved"; payload: EventPayload<"agent.question.resolved"> }
  | { topic: "agent.status"; payload: EventPayload<"agent.status"> }
  | { topic: "agent.providers.changed"; payload: EventPayload<"agent.providers.changed"> }
  | { topic: "agent.mode.changed"; payload: { adapterId: string; mode: AgentMode } };

export interface AgentAdapter {
  readonly id: string;
  readonly displayName: string;
  readonly capabilities: AgentCapabilities;
  /** Link to the vendor's terms, shown next to the agent in the picker. */
  readonly termsUrl?: string;

  start(workspaceRoot: string): Promise<void>;
  stop(): Promise<void>;
  healthCheck(): Promise<{ available: boolean; version?: string; reason?: string }>;

  getMode(): AgentMode;
  setMode(mode: AgentMode): void;

  listModels(): Promise<AgentModelInfo[]>;
  listSessions(): Promise<AgentSessionSummary[]>;
  createSession(opts?: { title?: string }): Promise<AgentSessionSummary>;
  getSessionHistory(sessionId: string): Promise<{
    session: AgentSessionSummary;
    messages: AgentMessage[];
  }>;
  deleteSession(sessionId: string): Promise<void>;
  renameSession(sessionId: string, title: string): Promise<AgentSessionSummary>;
  /** Roll the session (messages and file changes) back to before `messageId`. */
  revertSession(sessionId: string, messageId: string): Promise<AgentSessionSummary>;
  /** Undo the last revert. */
  unrevertSession(sessionId: string): Promise<AgentSessionSummary>;

  sendPrompt(input: Omit<AgentPromptSendParams, "adapterId">): Promise<void>;
  abort(sessionId: string): Promise<void>;
  respondPermission(req: {
    sessionId: string;
    permissionId: string;
    decision: "once" | "always" | "reject";
  }): Promise<void>;
  /** Answer an agent's ask_user questions. Omit `answers` when the user dismissed them. Only some agents ask. */
  respondQuestion?(req: {
    sessionId: string;
    questionId: string;
    answers?: AgentQuestionAnswers;
  }): Promise<void>;

  onEvent(listener: (event: NormalizedAgentEvent) => void): () => void;

  /** Whether and how the agent signs in. Absent for agents that manage their own sign-in. */
  authStatus?(): Promise<AgentAuthStatus>;
  /** Save an API key and restart the agent so it uses it. */
  setApiKey?(key: string): Promise<AgentAuthStatus>;
  /** Forget the saved API key and restart the agent. */
  clearApiKey?(): Promise<AgentAuthStatus>;
  /** What to run in a terminal to sign in with one of the agent's own methods. */
  loginSpec?(methodId: string): { command: string; args: string[]; env: Record<string, string>; title: string };
  /** Who is signed in through the agent's own program, or null. */
  readAccount?(): Promise<string | null>;
  /** Called after a sign-in finishes, so the agent restarts with the new sign-in. */
  afterLogin?(): Promise<void>;
  logout?(): Promise<AgentAuthStatus>;

  /** Model providers the agent can use, with whether each is connected. Only agents that bring their own providers (OpenCode). */
  listProviders?(): Promise<AgentProviderInfo[]>;
  connectProviderKey?(providerId: string, apiKey: string): Promise<AgentProviderInfo>;
  startProviderOAuth?(providerId: string, method: number): Promise<{ url: string; instructions: string; mode: "auto" | "code" }>;
  submitProviderOAuth?(providerId: string, method: number, code: string): Promise<void>;
}
