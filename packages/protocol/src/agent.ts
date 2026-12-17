import { z } from "zod";

export const AgentCapabilitiesSchema = z.object({
  structuredEvents: z.boolean(),
  streamingDeltas: z.boolean(),
  toolApprovals: z.boolean(),
  diffPreview: z.boolean(),
  modelSelection: z.boolean(),
  imageAttachments: z.boolean(),
  ptyFallback: z.boolean(),
  /** Restore a chat to an earlier message (with its file changes). Absent means supported. */
  checkpoints: z.boolean().optional(),
});
export type AgentCapabilities = z.infer<typeof AgentCapabilitiesSchema>;

export const AgentAdapterInfoSchema = z.object({
  id: z.string(),
  displayName: z.string(),
  available: z.boolean(),
  version: z.string().optional(),
  reason: z.string().optional(),
  /** The vendor's terms of service for this agent. */
  termsUrl: z.string().optional(),
  capabilities: AgentCapabilitiesSchema,
});
export type AgentAdapterInfo = z.infer<typeof AgentAdapterInfoSchema>;

export const AgentModelInfoSchema = z.object({
  /** The agent that offers this model. */
  adapterId: z.string().optional(),
  providerId: z.string(),
  modelId: z.string(),
  displayName: z.string(),
  /** Context window size in tokens, when the provider reports it. */
  contextLimit: z.number().optional(),
  /** Reasoning effort levels the model offers, as the agent names them (e.g. low, medium, high, max). */
  efforts: z.array(z.string()).optional(),
});
export type AgentModelInfo = z.infer<typeof AgentModelInfoSchema>;

export const AgentSessionSummarySchema = z.object({
  id: z.string(),
  adapterId: z.string(),
  title: z.string(),
  createdAt: z.number(),
  updatedAt: z.number(),
  status: z.enum(["idle", "running", "waiting_permission", "error"]),
  /** Set when the session was rolled back to before this message (checkpoint restore). */
  revertMessageId: z.string().optional(),
});
export type AgentSessionSummary = z.infer<typeof AgentSessionSummarySchema>;

export const AgentToolDiffSchema = z.object({
  path: z.string(),
  before: z.string().optional(),
  after: z.string().optional(),
  patch: z.string().optional(),
});
export type AgentToolDiff = z.infer<typeof AgentToolDiffSchema>;

export const AgentToolCallPartSchema = z.object({
  partType: z.literal("tool"),
  callId: z.string(),
  toolName: z.string(),
  status: z.enum(["pending", "running", "completed", "error"]),
  input: z.unknown().optional(),
  output: z.string().optional(),
  error: z.string().optional(),
  diffs: z.array(AgentToolDiffSchema).optional(),
  filePaths: z.array(z.string()).optional(),
  /** Human-readable title the agent gave this call, e.g. "Read package.json". */
  title: z.string().optional(),
  /** Exit code for shell commands, when known. */
  exitCode: z.number().optional(),
  /** Steps run by a subagent spawned from this call. */
  subtasks: z
    .array(
      z.object({
        tool: z.string(),
        title: z.string().optional(),
        status: z.enum(["pending", "running", "completed", "error"]),
      }),
    )
    .optional(),
});
export type AgentToolCallPart = z.infer<typeof AgentToolCallPartSchema>;

export const AgentTextPartSchema = z.object({
  partType: z.literal("text"),
  partId: z.string(),
  text: z.string(),
});

export const AgentReasoningPartSchema = z.object({
  partType: z.literal("reasoning"),
  partId: z.string(),
  text: z.string(),
});

export const AgentMessagePartSchema = z.discriminatedUnion("partType", [
  AgentTextPartSchema,
  AgentReasoningPartSchema,
  AgentToolCallPartSchema,
]);
export type AgentMessagePart = z.infer<typeof AgentMessagePartSchema>;

export const AgentTokenUsageSchema = z.object({
  input: z.number(),
  output: z.number(),
  reasoning: z.number(),
  cacheRead: z.number(),
  cacheWrite: z.number(),
  cost: z.number().optional(),
});
export type AgentTokenUsage = z.infer<typeof AgentTokenUsageSchema>;

export const AgentContextAttachmentSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("file"),
    path: z.string(),
  }),
  z.object({
    kind: z.literal("folder"),
    path: z.string(),
  }),
  z.object({
    kind: z.literal("selection"),
    path: z.string(),
    startLine: z.number().int().positive(),
    endLine: z.number().int().positive(),
    text: z.string(),
  }),
  z.object({
    kind: z.literal("image"),
    filename: z.string(),
    mimeType: z.string(),
    dataBase64: z.string(),
  }),
]);
export type AgentContextAttachment = z.infer<typeof AgentContextAttachmentSchema>;

/** What the user attached to a prompt, carried on their message so the conversation can show it. */
export const AgentMessageSchema = z.object({
  id: z.string(),
  sessionId: z.string(),
  role: z.enum(["user", "assistant", "system"]),
  createdAt: z.number(),
  parts: z.array(AgentMessagePartSchema),
  attachments: z.array(AgentContextAttachmentSchema).optional(),
  usage: AgentTokenUsageSchema.optional(),
  providerId: z.string().optional(),
  modelId: z.string().optional(),
});
export type AgentMessage = z.infer<typeof AgentMessageSchema>;

export const AgentPromptSendParamsSchema = z.object({
  adapterId: z.string().default("opencode"),
  sessionId: z.string(),
  text: z.string(),
  model: z
    .object({
      providerId: z.string(),
      modelId: z.string(),
    })
    .optional(),
  /** One of the selected model's efforts. Agents that do not support it ignore it. */
  effort: z.string().optional(),
  attachments: z.array(AgentContextAttachmentSchema).default([]),
});
export type AgentPromptSendParams = z.infer<typeof AgentPromptSendParamsSchema>;

export const AgentPermissionRequestSchema = z.object({
  sessionId: z.string(),
  permissionId: z.string(),
  adapterId: z.string(),
  title: z.string(),
  toolName: z.string().optional(),
  pattern: z.union([z.string(), z.array(z.string())]).optional(),
  metadata: z.record(z.unknown()).optional(),
});
export type AgentPermissionRequest = z.infer<typeof AgentPermissionRequestSchema>;

export const AgentPermissionRespondParamsSchema = z.object({
  adapterId: z.string().default("opencode"),
  sessionId: z.string(),
  permissionId: z.string(),
  decision: z.enum(["once", "always", "reject"]),
});

export const AgentQuestionOptionSchema = z.object({
  /** What is sent back to the agent when this option is chosen. */
  value: z.string(),
  label: z.string(),
  description: z.string().optional(),
});
export type AgentQuestionOption = z.infer<typeof AgentQuestionOptionSchema>;

/** One question the agent asks the user. */
export const AgentQuestionSchema = z.object({
  id: z.string(),
  /** The question itself. */
  prompt: z.string(),
  /** A short label for the question, e.g. "Database". */
  header: z.string().optional(),
  /**
   * single: pick one option. multi: pick any number. text: free text. confirm: yes or no.
   */
  type: z.enum(["single", "multi", "text", "confirm"]),
  options: z.array(AgentQuestionOptionSchema).default([]),
  /** Lets the user type an answer that is not in the list (single and multi). */
  allowOther: z.boolean().default(false),
  /** Hint shown in the text box (text, or the "other" box). */
  placeholder: z.string().optional(),
  /** Option values (or text) chosen before the user touches anything. */
  defaultValue: z.array(z.string()).optional(),
  /** When false the user may leave the question blank. Defaults to true. */
  required: z.boolean().default(true),
});
export type AgentQuestion = z.infer<typeof AgentQuestionSchema>;

export const AgentQuestionRequestSchema = z.object({
  sessionId: z.string(),
  questionId: z.string(),
  adapterId: z.string(),
  title: z.string().optional(),
  questions: z.array(AgentQuestionSchema).min(1),
});
export type AgentQuestionRequest = z.infer<typeof AgentQuestionRequestSchema>;

/** Answers by question id. Single, confirm and text answers hold one value; multi holds any number. */
export const AgentQuestionAnswersSchema = z.record(z.array(z.string()));
export type AgentQuestionAnswers = z.infer<typeof AgentQuestionAnswersSchema>;

export const AgentQuestionRespondParamsSchema = z.object({
  adapterId: z.string().default("opencode"),
  sessionId: z.string(),
  questionId: z.string(),
  /** Absent when the user dismissed the questions. */
  answers: AgentQuestionAnswersSchema.optional(),
});

export const AgentQuestionResolvedEventSchema = z.object({
  adapterId: z.string(),
  sessionId: z.string(),
  questionId: z.string(),
});

export const AgentModeSchema = z.enum(["ask", "yolo"]);
export type AgentMode = z.infer<typeof AgentModeSchema>;

export const AgentSetModeParamsSchema = z.object({
  adapterId: z.string().default("opencode"),
  mode: AgentModeSchema,
});

export const AgentSessionIdParamsSchema = z.object({
  adapterId: z.string().default("opencode"),
  sessionId: z.string(),
});

export const AgentSessionCreateParamsSchema = z.object({
  adapterId: z.string().default("opencode"),
  title: z.string().optional(),
});

export const AgentMessageDeltaEventSchema = z.object({
  adapterId: z.string(),
  sessionId: z.string(),
  messageId: z.string(),
  role: z.enum(["user", "assistant", "system"]).default("assistant"),
  partId: z.string(),
  partType: z.enum(["text", "reasoning"]),
  delta: z.string(),
  fullText: z.string().optional(),
});

export const AgentMessageUpdatedEventSchema = z.object({
  adapterId: z.string(),
  sessionId: z.string(),
  messageId: z.string(),
  role: z.enum(["user", "assistant", "system"]),
  createdAt: z.number(),
  usage: AgentTokenUsageSchema.optional(),
  providerId: z.string().optional(),
  modelId: z.string().optional(),
});

export const AgentSessionRenameParamsSchema = z.object({
  adapterId: z.string().default("opencode"),
  sessionId: z.string(),
  title: z.string().trim().min(1).max(200),
});

export const AgentSessionRevertParamsSchema = z.object({
  adapterId: z.string().default("opencode"),
  sessionId: z.string(),
  messageId: z.string(),
});

export const AgentToolUpdatedEventSchema = z.object({
  adapterId: z.string(),
  sessionId: z.string(),
  messageId: z.string(),
  part: AgentToolCallPartSchema,
});

export const AgentStatusEventSchema = z.object({
  adapterId: z.string(),
  sessionId: z.string(),
  status: z.enum(["idle", "running", "waiting_permission", "error"]),
  error: z.string().optional(),
});

export const AgentLoginMethodSchema = z.object({
  id: z.string(),
  label: z.string(),
  description: z.string().optional(),
});
export type AgentLoginMethod = z.infer<typeof AgentLoginMethodSchema>;

/** Sign-in done by the agent's own program, run in a terminal on the machine that hosts the daemon. */
export const AgentLoginStatusSchema = z.object({
  methods: z.array(AgentLoginMethodSchema),
  /** True or false when the daemon can tell, null when it cannot. */
  signedIn: z.boolean().nullable(),
  /** Who is signed in, for display. */
  account: z.string().optional(),
  canSignOut: z.boolean(),
});
export type AgentLoginStatus = z.infer<typeof AgentLoginStatusSchema>;

export const AgentApiKeyStatusSchema = z.object({
  /** False for agents that manage their own sign-in (OpenCode). */
  supported: z.boolean(),
  /** True when the agent cannot run without a key (Claude, Codex). */
  required: z.boolean(),
  /** Where the key in use comes from. A saved key wins over an environment variable. */
  source: z.enum(["stored", "env", "none"]),
  /** Environment variable names the agent reads, for display. */
  envVars: z.array(z.string()),
  /** Last four characters of the key in use. The key itself is never sent to the browser. */
  last4: z.string().optional(),
  /** A saved key exists, even when an environment variable is also set. */
  hasStored: z.boolean(),
});
export type AgentApiKeyStatus = z.infer<typeof AgentApiKeyStatusSchema>;

export const AgentAuthStatusSchema = z.object({
  adapterId: z.string(),
  apiKey: AgentApiKeyStatusSchema,
  /** How to sign in without a key, in words. Absent when the agent only runs with a key. */
  signInHint: z.string().optional(),
  /** Present when the agent can sign in through a terminal run by the daemon. */
  login: AgentLoginStatusSchema.optional(),
});
export type AgentAuthStatus = z.infer<typeof AgentAuthStatusSchema>;

export const AgentAuthSetApiKeyParamsSchema = z.object({
  adapterId: z.string(),
  apiKey: z
    .string()
    .trim()
    .min(8)
    .max(512)
    .refine((v) => !/\s/.test(v), "An API key has no spaces or line breaks."),
});

export const AgentAuthAdapterParamsSchema = z.object({ adapterId: z.string() });

export const AgentLoginStartParamsSchema = z.object({
  adapterId: z.string(),
  methodId: z.string(),
});

export const AgentLoginFinishedEventSchema = z.object({
  adapterId: z.string(),
  /** The terminal the sign-in ran in. */
  ptyId: z.string(),
  ok: z.boolean(),
  exitCode: z.number(),
});

/** A model provider an agent such as OpenCode can use (Anthropic, OpenAI, OpenRouter, ...). */
export const AgentProviderMethodSchema = z.object({
  /** Position in the provider's list of sign-in methods; sent back to start the sign-in. */
  index: z.number(),
  type: z.enum(["oauth", "api"]),
  label: z.string(),
});

export const AgentProviderInfoSchema = z.object({
  id: z.string(),
  name: z.string(),
  connected: z.boolean(),
  /** Where the credential comes from, when connected: a saved key, an environment variable, or config. */
  source: z.string().optional(),
  /** Environment variables the provider reads a key from. */
  env: z.array(z.string()),
  methods: z.array(AgentProviderMethodSchema),
  modelCount: z.number(),
});
export type AgentProviderInfo = z.infer<typeof AgentProviderInfoSchema>;

export const AgentProvidersParamsSchema = z.object({ adapterId: z.string().default("opencode") }).optional();

export const AgentProviderConnectKeyParamsSchema = z.object({
  adapterId: z.string().default("opencode"),
  providerId: z.string().min(1),
  apiKey: z
    .string()
    .trim()
    .min(8)
    .max(512)
    .refine((v) => !/\s/.test(v), "An API key has no spaces or line breaks."),
});

export const AgentProviderOauthStartParamsSchema = z.object({
  adapterId: z.string().default("opencode"),
  providerId: z.string().min(1),
  method: z.number().int().min(0),
});

export const AgentProviderOauthStartResultSchema = z.object({
  /** Open this link in a browser. */
  url: z.string(),
  /** What to do there, for example "Enter code: ABCD-1234". */
  instructions: z.string(),
  /** auto: the daemon finishes by itself once the user is done. code: the user pastes a code back. */
  mode: z.enum(["auto", "code"]),
});

export const AgentProviderOauthSubmitParamsSchema = z.object({
  adapterId: z.string().default("opencode"),
  providerId: z.string().min(1),
  method: z.number().int().min(0),
  code: z.string().trim().min(1).max(4096),
});

export const AgentProvidersChangedEventSchema = z.object({
  adapterId: z.string(),
  providerId: z.string(),
  ok: z.boolean(),
  error: z.string().optional(),
});
