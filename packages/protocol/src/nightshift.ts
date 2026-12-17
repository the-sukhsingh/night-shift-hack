import { z } from "zod";

export const TriggerTypeSchema = z.enum(["adhoc", "cron_create", "cron_run"]);
export const ReportChannelSchema = z.enum(["github", "discord", "slack", "email"]);
export const TaskStatusSchema = z.enum(["[ ]", "[/]", "[x]", "[!]"]);
export const AgentRoleSchema = z.enum(["scanner", "tirion", "verifier", "reporter"]);

export const WorkflowNodeSchema = z.object({
  id: z.string(),
  template: z.enum([
    "sonarqube-remediate",
    "test-gen",
    "cve-patch",
    "repo-audit",
    "morning-report",
  ]),
  label: z.string(),
  dependsOn: z.array(z.string()),
  params: z.record(z.string(), z.string()).optional(),
});

export const WorkflowDAGSchema = z.object({
  nodes: z.array(WorkflowNodeSchema),
});

export const TaskItemSchema = z.object({
  id: z.string(),
  status: TaskStatusSchema,
  role: AgentRoleSchema,
  title: z.string(),
  deps: z.array(z.string()),
  retries: z.number().int().nonnegative(),
  maxRetries: z.number().int().positive(),
});

export const WorkflowClarifyParamsSchema = z.object({
  prompt: z.string().min(1),
  triggerType: TriggerTypeSchema.default("adhoc"),
});

export const WorkflowClarifyResultSchema = z.object({
  needsClarification: z.boolean(),
  questions: z.array(
    z.object({
      id: z.string(),
      question: z.string(),
      options: z.array(z.string()),
      required: z.boolean(),
    }),
  ),
});

export const WorkflowCompileParamsSchema = z.object({
  prompt: z.string().min(1),
  answers: z.record(z.string(), z.string()).optional(),
});

export const WorkflowCompileResultSchema = z.object({
  dag: WorkflowDAGSchema,
  tasks: z.array(TaskItemSchema),
});

export const WorkflowStartParamsSchema = z.object({
  prompt: z.string().min(1),
  triggerType: TriggerTypeSchema.default("adhoc"),
  dag: WorkflowDAGSchema,
  channels: z.array(ReportChannelSchema).default(["github"]),
  maxRetries: z.number().int().min(1).max(5).default(3),
});

export const WorkflowStartResultSchema = z.object({
  runId: z.string(),
  branch: z.string(),
});

export const WorkflowStatusParamsSchema = z.object({
  runId: z.string().min(1),
});

export const WorkflowStatusResultSchema = z.object({
  manifest: z.object({
    runId: z.string(),
    prompt: z.string(),
    triggerType: TriggerTypeSchema,
    branch: z.string(),
    status: z.enum(["pending", "running", "completed", "failed"]),
    prMode: z.enum(["ready", "draft-needs-review"]),
    maxRetries: z.number(),
    channels: z.array(ReportChannelSchema),
    startedAt: z.string(),
    finishedAt: z.string().optional(),
    dag: WorkflowDAGSchema,
  }),
  tasks: z.array(TaskItemSchema),
});

export const StateReadMemoryParamsSchema = z.object({
  runId: z.string().optional(),
});

export const StateReadMemoryResultSchema = z.object({
  globalMemory: z.string(),
  findings: z.string().optional(),
  report: z.string().optional(),
});

export const SonarQubeScanParamsSchema = z.object({
  runId: z.string().min(1),
});

export const SonarQubeScanResultSchema = z.object({
  gateStatus: z.enum(["OK", "ERROR"]),
  issueCount: z.number().int().nonnegative(),
  findingsMarkdown: z.string(),
});

export const ReportDispatchParamsSchema = z.object({
  runId: z.string().min(1),
  channels: z.array(ReportChannelSchema).default(["github"]),
});

export const ReportDispatchResultSchema = z.object({
  prUrl: z.string().optional(),
  results: z.array(
    z.object({
      channel: ReportChannelSchema,
      ok: z.boolean(),
      externalUrl: z.string().optional(),
      mocked: z.boolean().optional(),
      error: z.string().optional(),
    }),
  ),
});

export const WorkflowStepUpdatedEventSchema = z.object({
  runId: z.string(),
  taskId: z.string(),
  status: TaskStatusSchema,
  retryCount: z.number().int().nonnegative(),
});

export const StateFileChangedEventSchema = z.object({
  runId: z.string(),
  path: z.string(),
  content: z.string(),
});

export const SonarQubeGateEvaluatedEventSchema = z.object({
  runId: z.string(),
  gateStatus: z.enum(["OK", "ERROR"]),
  issueCount: z.number().int().nonnegative(),
});
