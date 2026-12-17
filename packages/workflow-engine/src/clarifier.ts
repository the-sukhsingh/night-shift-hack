import { PRECREATED_WORKFLOWS } from './templates.js';
import type { ClarifyQuestion, ClarifyResult, TriggerType } from './types.js';

/**
 * Adaptive Clarifier Gate:
 * - `cron_run`: never blocks scheduled execution (`needsClarification: false`)
 * - `cron_create`: asks once during cron setup if schedule/scope/channel is unspecified
 * - `adhoc`: asks only when prompt is ambiguous or missing delivery channel
 */
export function evaluateClarification(
  prompt: string,
  triggerType: TriggerType,
): ClarifyResult {
  if (triggerType === 'cron_run') {
    return { needsClarification: false, questions: [] };
  }

  const lower = prompt.toLowerCase();
  const questions: ClarifyQuestion[] = [];

  const hasTemplateMatch = PRECREATED_WORKFLOWS.some((tpl) =>
    tpl.keywords.some((kw) => lower.includes(kw)),
  );
  if (!hasTemplateMatch) {
    questions.push({
      id: 'workflow_scope',
      question: 'Which pre-created overnight workflow should NightShift prioritize for this prompt?',
      options: [
        'Tech-Debt & SonarQube Auto-Remediation',
        'Automated Test Generation & Coverage Boost',
        'Dependency & Security CVE Patching',
        'Nightly Repo Health Audit & Documentation Sync',
      ],
      required: true,
    });
  }

  const hasChannel = ['discord', 'slack', 'email', 'github', 'pr'].some((c) =>
    lower.includes(c),
  );
  if (!hasChannel) {
    questions.push({
      id: 'report_channels',
      question: 'Where should the Morning Report be delivered when the run finishes?',
      options: ['GitHub PR + Slack', 'GitHub PR + Discord', 'GitHub PR + Email', 'Web Dashboard only'],
      required: false,
    });
  }

  if (triggerType === 'cron_create') {
    const hasSchedule = ['cron', 'nightly', 'daily', 'every', 'am', 'pm', '*'].some((s) =>
      lower.includes(s),
    );
    if (!hasSchedule) {
      questions.push({
        id: 'cron_schedule',
        question: 'When should this scheduled NightShift job run?',
        options: ['Daily at 11:00 PM (0 23 * * *)', 'Weekdays at 1:00 AM (0 1 * * 1-5)', 'Weekly on Sunday 2:00 AM (0 2 * * 0)'],
        required: true,
      });
    }
  }

  return {
    needsClarification: questions.length > 0,
    questions,
  };
}
