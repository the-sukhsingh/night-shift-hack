import { z } from "zod";
import {
  AgentAdapterInfoSchema,
  AgentAuthAdapterParamsSchema,
  AgentAuthSetApiKeyParamsSchema,
  AgentAuthStatusSchema,
  AgentLoginFinishedEventSchema,
  AgentLoginStartParamsSchema,
  AgentProviderConnectKeyParamsSchema,
  AgentProviderInfoSchema,
  AgentProviderOauthStartParamsSchema,
  AgentProviderOauthStartResultSchema,
  AgentProviderOauthSubmitParamsSchema,
  AgentProvidersChangedEventSchema,
  AgentProvidersParamsSchema,
  AgentMessageDeltaEventSchema,
  AgentMessageSchema,
  AgentModeSchema,
  AgentModelInfoSchema,
  AgentPermissionRequestSchema,
  AgentPermissionRespondParamsSchema,
  AgentPromptSendParamsSchema,
  AgentQuestionRequestSchema,
  AgentQuestionRespondParamsSchema,
  AgentQuestionResolvedEventSchema,
  AgentSessionCreateParamsSchema,
  AgentSessionIdParamsSchema,
  AgentSessionRenameParamsSchema,
  AgentSessionSummarySchema,
  AgentSetModeParamsSchema,
  AgentStatusEventSchema,
  AgentToolUpdatedEventSchema,
  AgentMessageUpdatedEventSchema,
  AgentSessionRevertParamsSchema,
} from "./agent.js";
import {
  FsCreateParamsSchema,
  FsDeleteParamsSchema,
  FsGrepParamsSchema,
  FsGrepResultSchema,
  FsListDirParamsSchema,
  FsListDirResultSchema,
  FsReadFileParamsSchema,
  FsReadFileResultSchema,
  FsRenameParamsSchema,
  FsSearchFilesParamsSchema,
  FsSearchFilesResultSchema,
  FsStatParamsSchema,
  FsStatResultSchema,
  FsWatchEventsPayloadSchema,
  FsWriteFileParamsSchema,
  FsWriteFileResultSchema,
} from "./fs.js";
import {
  GitBranchesResultSchema,
  GitCommitParamsSchema,
  GitCommitResultSchema,
  GitDiffParamsSchema,
  GitDiffResultSchema,
  GitPathsParamsSchema,
  GitStatusResultSchema,
} from "./git.js";
import {
  PtyDataEventSchema,
  PtyExitEventSchema,
  PtyInfoSchema,
  PtyKillParamsSchema,
  PtyResizeParamsSchema,
  PtySpawnParamsSchema,
  PtyWriteParamsSchema,
} from "./pty.js";
import {
  PushEndpointParamsSchema,
  PushPresenceParamsSchema,
  PushSubscribeParamsSchema,
} from "./push.js";
import {
  TunnelInfoSchema,
  TunnelListResultSchema,
  TunnelStartParamsSchema,
  TunnelStopParamsSchema,
} from "./tunnel.js";
import {
  ReportDispatchParamsSchema,
  ReportDispatchResultSchema,
  SonarQubeGateEvaluatedEventSchema,
  SonarQubeScanParamsSchema,
  SonarQubeScanResultSchema,
  StateFileChangedEventSchema,
  StateReadMemoryParamsSchema,
  StateReadMemoryResultSchema,
  WorkflowClarifyParamsSchema,
  WorkflowClarifyResultSchema,
  WorkflowCompileParamsSchema,
  WorkflowCompileResultSchema,
  WorkflowStartParamsSchema,
  WorkflowStartResultSchema,
  WorkflowStatusParamsSchema,
  WorkflowStatusResultSchema,
  WorkflowStepUpdatedEventSchema,
} from "./nightshift.js";
import {
  ReconnectTokenRotateResultSchema,
  SessionInfoResultSchema,
  WorkspaceInfoSchema,
  WorkspaceListParamsSchema,
  WorkspaceListResultSchema,
  WorkspaceSwitchParamsSchema,
} from "./session.js";

const EmptyParamsSchema = z.object({}).optional();
const OkResultSchema = z.object({ ok: z.literal(true) });

export const RpcMethodSchemas = {
  "session.info": { params: EmptyParamsSchema, result: SessionInfoResultSchema },
  "session.workspaces.list": { params: WorkspaceListParamsSchema, result: WorkspaceListResultSchema },
  "session.workspaces.switch": { params: WorkspaceSwitchParamsSchema, result: WorkspaceInfoSchema },
  "session.reconnectToken.rotate": { params: EmptyParamsSchema, result: ReconnectTokenRotateResultSchema },

  "fs.listDir": { params: FsListDirParamsSchema, result: FsListDirResultSchema },
  "fs.stat": { params: FsStatParamsSchema, result: FsStatResultSchema },
  "fs.readFile": { params: FsReadFileParamsSchema, result: FsReadFileResultSchema },
  "fs.writeFile": { params: FsWriteFileParamsSchema, result: FsWriteFileResultSchema },
  "fs.create": { params: FsCreateParamsSchema, result: OkResultSchema },
  "fs.rename": { params: FsRenameParamsSchema, result: OkResultSchema },
  "fs.delete": { params: FsDeleteParamsSchema, result: OkResultSchema },
  "fs.searchFiles": { params: FsSearchFilesParamsSchema, result: FsSearchFilesResultSchema },
  "fs.grep": { params: FsGrepParamsSchema, result: FsGrepResultSchema },

  "git.status": { params: EmptyParamsSchema, result: GitStatusResultSchema },
  "git.diff": { params: GitDiffParamsSchema, result: GitDiffResultSchema },
  "git.stage": { params: GitPathsParamsSchema, result: OkResultSchema },
  "git.unstage": { params: GitPathsParamsSchema, result: OkResultSchema },
  "git.discard": { params: GitPathsParamsSchema, result: OkResultSchema },
  "git.commit": { params: GitCommitParamsSchema, result: GitCommitResultSchema },
  "git.branches": { params: EmptyParamsSchema, result: GitBranchesResultSchema },

  "pty.spawn": { params: PtySpawnParamsSchema, result: PtyInfoSchema },
  "pty.resize": { params: PtyResizeParamsSchema, result: OkResultSchema },
  "pty.write": { params: PtyWriteParamsSchema, result: OkResultSchema },
  "pty.kill": { params: PtyKillParamsSchema, result: OkResultSchema },
  "pty.list": { params: EmptyParamsSchema, result: z.object({ ptys: z.array(PtyInfoSchema) }) },

  "agent.adapters.list": {
    params: EmptyParamsSchema,
    result: z.object({ adapters: z.array(AgentAdapterInfoSchema), mode: AgentModeSchema }),
  },
  "agent.auth.status": {
    params: EmptyParamsSchema,
    result: z.object({ agents: z.array(AgentAuthStatusSchema) }),
  },
  "agent.auth.setApiKey": { params: AgentAuthSetApiKeyParamsSchema, result: AgentAuthStatusSchema },
  "agent.auth.clearApiKey": { params: AgentAuthAdapterParamsSchema, result: AgentAuthStatusSchema },
  "agent.auth.loginStart": { params: AgentLoginStartParamsSchema, result: PtyInfoSchema },
  "agent.auth.logout": { params: AgentAuthAdapterParamsSchema, result: AgentAuthStatusSchema },
  "agent.providers.list": {
    params: AgentProvidersParamsSchema,
    result: z.object({ providers: z.array(AgentProviderInfoSchema) }),
  },
  "agent.providers.connectKey": { params: AgentProviderConnectKeyParamsSchema, result: AgentProviderInfoSchema },
  "agent.providers.oauthStart": {
    params: AgentProviderOauthStartParamsSchema,
    result: AgentProviderOauthStartResultSchema,
  },
  "agent.providers.oauthSubmit": { params: AgentProviderOauthSubmitParamsSchema, result: OkResultSchema },
  "agent.models.list": {
    params: z.object({ adapterId: z.string().default("opencode") }).optional(),
    result: z.object({ models: z.array(AgentModelInfoSchema) }),
  },
  "agent.sessions.list": {
    params: z.object({ adapterId: z.string().default("opencode") }).optional(),
    result: z.object({ sessions: z.array(AgentSessionSummarySchema) }),
  },
  "agent.sessions.create": {
    params: AgentSessionCreateParamsSchema,
    result: AgentSessionSummarySchema,
  },
  "agent.sessions.get": {
    params: AgentSessionIdParamsSchema,
    result: z.object({
      session: AgentSessionSummarySchema,
      messages: z.array(AgentMessageSchema),
    }),
  },
  "agent.sessions.delete": {
    params: AgentSessionIdParamsSchema,
    result: OkResultSchema,
  },
  "agent.sessions.rename": {
    params: AgentSessionRenameParamsSchema,
    result: AgentSessionSummarySchema,
  },
  "agent.sessions.revert": {
    params: AgentSessionRevertParamsSchema,
    result: AgentSessionSummarySchema,
  },
  "agent.sessions.unrevert": {
    params: AgentSessionIdParamsSchema,
    result: AgentSessionSummarySchema,
  },
  "agent.prompt.send": {
    params: AgentPromptSendParamsSchema,
    result: OkResultSchema,
  },
  "agent.prompt.abort": {
    params: AgentSessionIdParamsSchema,
    result: OkResultSchema,
  },
  "agent.permission.respond": {
    params: AgentPermissionRespondParamsSchema,
    result: OkResultSchema,
  },
  "agent.question.respond": {
    params: AgentQuestionRespondParamsSchema,
    result: OkResultSchema,
  },
  "agent.config.setMode": {
    params: AgentSetModeParamsSchema,
    result: z.object({ mode: AgentModeSchema }),
  },

  "push.subscribe": { params: PushSubscribeParamsSchema, result: OkResultSchema },
  "push.unsubscribe": { params: PushEndpointParamsSchema, result: OkResultSchema },
  "push.presence": { params: PushPresenceParamsSchema, result: OkResultSchema },
  "push.test": { params: PushEndpointParamsSchema, result: OkResultSchema },

  "tunnel.list": { params: EmptyParamsSchema, result: TunnelListResultSchema },
  "tunnel.start": { params: TunnelStartParamsSchema, result: TunnelInfoSchema },
  "tunnel.stop": { params: TunnelStopParamsSchema, result: OkResultSchema },

  "workflow.clarify": { params: WorkflowClarifyParamsSchema, result: WorkflowClarifyResultSchema },
  "workflow.compile": { params: WorkflowCompileParamsSchema, result: WorkflowCompileResultSchema },
  "workflow.start": { params: WorkflowStartParamsSchema, result: WorkflowStartResultSchema },
  "workflow.status": { params: WorkflowStatusParamsSchema, result: WorkflowStatusResultSchema },
  "state.readMemory": { params: StateReadMemoryParamsSchema, result: StateReadMemoryResultSchema },
  "sonarqube.scan": { params: SonarQubeScanParamsSchema, result: SonarQubeScanResultSchema },
  "report.dispatch": { params: ReportDispatchParamsSchema, result: ReportDispatchResultSchema },
} as const;

export type RpcMethod = keyof typeof RpcMethodSchemas;
export type RpcParams<M extends RpcMethod> = z.input<(typeof RpcMethodSchemas)[M]["params"]>;
export type RpcResult<M extends RpcMethod> = z.infer<(typeof RpcMethodSchemas)[M]["result"]>;

export const EventTopicSchemas = {
  "session.stateChanged": WorkspaceInfoSchema,
  "fs.watchEvents": FsWatchEventsPayloadSchema,
  "git.statusChanged": GitStatusResultSchema,
  "pty.data": PtyDataEventSchema,
  "pty.exit": PtyExitEventSchema,
  "agent.session.updated": AgentSessionSummarySchema,
  "agent.message.delta": AgentMessageDeltaEventSchema,
  "agent.message.updated": AgentMessageUpdatedEventSchema,
  "agent.tool.updated": AgentToolUpdatedEventSchema,
  "agent.permission.requested": AgentPermissionRequestSchema,
  "agent.question.requested": AgentQuestionRequestSchema,
  "agent.question.resolved": AgentQuestionResolvedEventSchema,
  "agent.status": AgentStatusEventSchema,
  "agent.login.finished": AgentLoginFinishedEventSchema,
  "agent.providers.changed": AgentProvidersChangedEventSchema,
  "agent.mode.changed": z.object({ adapterId: z.string(), mode: AgentModeSchema }),
  "tunnel.updated": TunnelInfoSchema,
  "workflow.stepUpdated": WorkflowStepUpdatedEventSchema,
  "state.fileChanged": StateFileChangedEventSchema,
  "sonarqube.gateEvaluated": SonarQubeGateEvaluatedEventSchema,
} as const;

export type EventTopic = keyof typeof EventTopicSchemas;
export type EventPayload<T extends EventTopic> = z.infer<(typeof EventTopicSchemas)[T]>;
