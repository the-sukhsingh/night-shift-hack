import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface SonarIssue {
  key: string;
  severity: string;
  message: string;
  component: string;
  line?: number;
}

export interface SonarScanResult {
  gateStatus: "OK" | "ERROR";
  issues: SonarIssue[];
  findingsMarkdown: string;
  mocked?: boolean;
}

/**
 * Runs SonarQube Cloud analysis (`sonar-scanner`) and polls Quality Gate + open issues.
 */
export class SonarQubeClient {
  private readonly hostUrl = process.env.SONAR_HOST_URL || "https://sonarcloud.io";
  private readonly token = process.env.SONAR_TOKEN;
  private readonly org = process.env.SONAR_ORG;
  private readonly projectKey = process.env.SONAR_PROJECT_KEY;
  private readonly mockMode =
    process.env.NIGHTSHIFT_MOCK_MODE === "true" || !this.token || !this.projectKey;

  async scanAndEvaluate(workspaceRoot: string, branch: string): Promise<SonarScanResult> {
    if (this.mockMode) {
      return {
        gateStatus: "OK",
        issues: [],
        mocked: true,
        findingsMarkdown: [
          `# SonarQube Cloud Scan — \`${branch}\` (Mock Mode)`,
          "",
          "- **Quality Gate:** `OK`",
          "- **Open Blocker/Critical Issues:** 0",
        ].join("\n"),
      };
    }

    await execFileAsync(
      "sonar-scanner",
      [
        `-Dsonar.projectKey=${this.projectKey}`,
        ...(this.org ? [`-Dsonar.organization=${this.org}`] : []),
        `-Dsonar.host.url=${this.hostUrl}`,
        `-Dsonar.branch.name=${branch}`,
      ],
      {
        cwd: workspaceRoot,
        timeout: 10 * 60 * 1000,
        env: { ...process.env, SONAR_TOKEN: this.token },
      },
    );

    const authHeader = `Basic ${Buffer.from(`${this.token}:`).toString("base64")}`;
    const gateRes = await fetch(
      `${this.hostUrl}/api/qualitygates/project_status?projectKey=${encodeURIComponent(this.projectKey!)}&branch=${encodeURIComponent(branch)}`,
      { headers: { Authorization: authHeader } },
    );
    const gateJson = (await gateRes.json()) as {
      projectStatus?: { status?: "OK" | "ERROR" | "WARN" };
    };
    const gateStatus: "OK" | "ERROR" =
      gateJson.projectStatus?.status === "OK" ? "OK" : "ERROR";

    const issuesRes = await fetch(
      `${this.hostUrl}/api/issues/search?componentKeys=${encodeURIComponent(this.projectKey!)}&branch=${encodeURIComponent(branch)}&resolved=false&ps=15`,
      { headers: { Authorization: authHeader } },
    );
    const issuesJson = (await issuesRes.json()) as { issues?: SonarIssue[] };
    const issues = issuesJson.issues ?? [];

    const findingsMarkdown = [
      `# SonarQube Cloud Scan — \`${branch}\``,
      "",
      `- **Quality Gate:** \`${gateStatus}\``,
      `- **Open Issues:** ${issues.length}`,
      "",
      ...issues.map(
        (i) => `- **[${i.severity}]** \`${i.component}:${i.line ?? 0}\` — ${i.message}`,
      ),
    ].join("\n");

    return { gateStatus, issues, findingsMarkdown };
  }
}
