export type TaskStatus = '[ ]' | '[/]' | '[x]' | '[!]';

export type AgentRole = 'scanner' | 'tirion' | 'verifier' | 'reporter';

export type TriggerType = 'adhoc' | 'cron_create' | 'cron_run';

export type WorkflowTemplateId =
  | 'sonarqube-remediate'
  | 'test-gen'
  | 'cve-patch'
  | 'repo-audit'
  | 'morning-report';

export interface TaskItem {
  id: string;
  status: TaskStatus;
  role: AgentRole;
  title: string;
  deps: string[];
  retries: number;
  maxRetries: number;
}

export interface WorkflowNode {
  id: string;
  template: WorkflowTemplateId;
  label: string;
  dependsOn: string[];
  params?: Record<string, string>;
}

export interface WorkflowDAG {
  nodes: WorkflowNode[];
}

export type ReportChannel = 'github' | 'discord' | 'slack' | 'email';

export interface RunManifest {
  runId: string;
  prompt: string;
  triggerType: TriggerType;
  branch: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  prMode: 'ready' | 'draft-needs-review';
  maxRetries: number;
  channels: ReportChannel[];
  startedAt: string;
  finishedAt?: string;
  dag: WorkflowDAG;
}

export interface ClarifyQuestion {
  id: string;
  question: string;
  options: string[];
  required: boolean;
}

export interface ClarifyResult {
  needsClarification: boolean;
  questions: ClarifyQuestion[];
}
