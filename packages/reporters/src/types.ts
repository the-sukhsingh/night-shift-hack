import type { ReportChannel, RunManifest, TaskItem } from '@nightshift/workflow-engine';

export interface CompiledReport {
  runId: string;
  title: string;
  summary: string;
  markdown: string;
  prMode: 'ready' | 'draft-needs-review';
  branch: string;
  gateStatus: 'OK' | 'ERROR';
  tasksCompleted: number;
  tasksTotal: number;
  prUrl?: string;
}

export interface AdapterResult {
  channel: ReportChannel;
  ok: boolean;
  externalUrl?: string;
  mocked?: boolean;
  error?: string;
}

export interface ReportAdapter {
  readonly channel: ReportChannel;
  send(report: CompiledReport): Promise<AdapterResult>;
}

/** Builds a structured Morning Report (`report.md` + metadata) from Filesystem-as-State. */
export function synthesizeReport(
  manifest: RunManifest,
  tasks: TaskItem[],
  findingsMarkdown: string,
  gateStatus: 'OK' | 'ERROR',
): CompiledReport {
  const completed = tasks.filter((t) => t.status === '[x]').length;
  const failed = tasks.filter((t) => t.status === '[!]').length;
  const statusEmoji = gateStatus === 'OK' && failed === 0 ? 'PASS' : 'NEEDS REVIEW';

  const lines = [
    `# NightShift Morning Report — ${manifest.runId}`,
    '',
    `- **Status:** ${statusEmoji} (SonarQube Gate: \`${gateStatus}\`)`,
    `- **Branch:** \`${manifest.branch}\` (${manifest.prMode === 'draft-needs-review' ? 'Draft PR — needs-review' : 'Ready PR'})`,
    `- **Tasks:** ${completed}/${tasks.length} completed (${failed} failed)`,
    `- **Prompt:** ${manifest.prompt}`,
    '',
    '## Task Breakdown (`tasks.md`)',
    ...tasks.map((t) => `- ${t.status} \`${t.id}\` (${t.role}): ${t.title}`),
    '',
    '## SonarQube & Verification Findings',
    findingsMarkdown.trim(),
    '',
  ];

  return {
    runId: manifest.runId,
    title: `NightShift (${manifest.runId}): ${completed}/${tasks.length} tasks — Gate ${gateStatus}`,
    summary: `${completed}/${tasks.length} tasks completed on ${manifest.branch}. SonarQube Quality Gate: ${gateStatus}.`,
    markdown: lines.join('\n'),
    prMode: manifest.prMode,
    branch: manifest.branch,
    gateStatus,
    tasksCompleted: completed,
    tasksTotal: tasks.length,
  };
}
