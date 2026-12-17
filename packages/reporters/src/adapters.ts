import type { AdapterResult, CompiledReport, ReportAdapter } from './types.js';

export interface WebhookConfig {
  webhookUrl?: string;
  mockMode?: boolean;
}

export class DiscordAdapter implements ReportAdapter {
  readonly channel = 'discord' as const;

  constructor(private readonly config: WebhookConfig) {}

  async send(report: CompiledReport): Promise<AdapterResult> {
    if (this.config.mockMode || !this.config.webhookUrl) {
      return { channel: 'discord', ok: true, mocked: true };
    }

    const color = report.gateStatus === 'OK' ? 0x22c55e : 0xf59e0b;
    const res = await fetch(this.config.webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        embeds: [
          {
            title: report.title,
            description: report.summary,
            color,
            fields: [
              { name: 'Branch', value: `\`${report.branch}\``, inline: true },
              { name: 'Quality Gate', value: report.gateStatus, inline: true },
              { name: 'Tasks', value: `${report.tasksCompleted}/${report.tasksTotal}`, inline: true },
              ...(report.prUrl ? [{ name: 'Pull Request', value: report.prUrl }] : []),
            ],
          },
        ],
      }),
    });

    if (!res.ok) {
      return { channel: 'discord', ok: false, error: `Discord HTTP ${res.status}` };
    }
    return { channel: 'discord', ok: true };
  }
}

export class SlackAdapter implements ReportAdapter {
  readonly channel = 'slack' as const;

  constructor(private readonly config: WebhookConfig) {}

  async send(report: CompiledReport): Promise<AdapterResult> {
    if (this.config.mockMode || !this.config.webhookUrl) {
      return { channel: 'slack', ok: true, mocked: true };
    }

    const res = await fetch(this.config.webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: report.title,
        blocks: [
          { type: 'header', text: { type: 'plain_text', text: report.title } },
          { type: 'section', text: { type: 'mrkdwn', text: report.summary } },
          {
            type: 'section',
            fields: [
              { type: 'mrkdwn', text: `*Branch:*\n\`${report.branch}\`` },
              { type: 'mrkdwn', text: `*SonarQube Gate:*\n${report.gateStatus}` },
            ],
          },
        ],
      }),
    });

    if (!res.ok) {
      return { channel: 'slack', ok: false, error: `Slack HTTP ${res.status}` };
    }
    return { channel: 'slack', ok: true };
  }
}

export interface GitHubConfig {
  token?: string;
  owner?: string;
  repo?: string;
  baseBranch?: string;
  mockMode?: boolean;
}

export class GitHubAdapter implements ReportAdapter {
  readonly channel = 'github' as const;

  constructor(private readonly config: GitHubConfig) {}

  async send(report: CompiledReport): Promise<AdapterResult> {
    if (this.config.mockMode || !this.config.token || !this.config.owner || !this.config.repo) {
      return {
        channel: 'github',
        ok: true,
        mocked: true,
        externalUrl: `https://github.com/${this.config.owner ?? 'org'}/${this.config.repo ?? 'repo'}/pull/mock`,
      };
    }

    const res = await fetch(
      `https://api.github.com/repos/${this.config.owner}/${this.config.repo}/pulls`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.config.token}`,
          Accept: 'application/vnd.github+json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          title: report.title,
          head: report.branch,
          base: this.config.baseBranch ?? 'main',
          body: report.markdown,
          draft: report.prMode === 'draft-needs-review',
        }),
      },
    );

    if (!res.ok) {
      return { channel: 'github', ok: false, error: `GitHub HTTP ${res.status}` };
    }
    const json = (await res.json()) as { html_url?: string };
    return { channel: 'github', ok: true, externalUrl: json.html_url };
  }
}

export class EmailAdapter implements ReportAdapter {
  readonly channel = 'email' as const;

  constructor(
    private readonly config: { resendApiKey?: string; from?: string; to?: string; mockMode?: boolean },
  ) {}

  async send(report: CompiledReport): Promise<AdapterResult> {
    if (this.config.mockMode || !this.config.resendApiKey || !this.config.to) {
      return { channel: 'email', ok: true, mocked: true };
    }

    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.config.resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: this.config.from ?? 'nightshift@example.com',
        to: [this.config.to],
        subject: report.title,
        text: report.markdown,
      }),
    });

    if (!res.ok) {
      return { channel: 'email', ok: false, error: `Resend HTTP ${res.status}` };
    }
    return { channel: 'email', ok: true };
  }
}

/** Dispatches a CompiledReport across all configured adapters, enriching PR URL first if GitHub is enabled. */
export async function dispatchReport(
  report: CompiledReport,
  adapters: ReportAdapter[],
): Promise<AdapterResult[]> {
  const results: AdapterResult[] = [];
  const github = adapters.find((a) => a.channel === 'github');
  const others = adapters.filter((a) => a.channel !== 'github');

  if (github) {
    const ghRes = await github.send(report);
    results.push(ghRes);
    if (ghRes.externalUrl) {
      report.prUrl = ghRes.externalUrl;
    }
  }

  const otherResults = await Promise.all(others.map((a) => a.send(report)));
  return [...results, ...otherResults];
}
