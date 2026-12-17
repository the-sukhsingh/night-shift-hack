import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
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

async function resolveSonarTarget(workspaceRoot: string): Promise<{
  projectKey?: string;
  org?: string;
}> {
  let projectKey: string | undefined;
  let org: string | undefined;

  // 1. Per-repo sonar-project.properties
  try {
    const raw = await fs.readFile(path.join(workspaceRoot, "sonar-project.properties"), "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq === -1) continue;
      const k = trimmed.slice(0, eq).trim();
      const v = trimmed.slice(eq + 1).trim();
      if (k === "sonar.projectKey" && v) projectKey = v;
      if (k === "sonar.organization" && v) org = v;
    }
  } catch {
    // No sonar-project.properties in workspace
  }

  // 2. Auto-derive from git remote origin (SonarCloud default "<owner>_<repo>")
  if (!projectKey) {
    try {
      const { stdout } = await execFileAsync("git", ["remote", "get-url", "origin"], {
        cwd: workspaceRoot,
      });
      const match = /github\.com[:/]([^/]+)\/([^/\s]+?)(?:\.git)?$/.exec(stdout.trim());
      if (match?.[1] && match?.[2]) {
        projectKey = `${match[1]}_${match[2]}`;
        org ||= process.env.SONAR_ORG || match[1].toLowerCase();
      }
    } catch {
      // Not a git repo or no origin remote
    }
  }

  // 3. Environment fallback
  projectKey ||= process.env.SONAR_PROJECT_KEY || undefined;
  org ||= process.env.SONAR_ORG || undefined;

  return { projectKey, org };
}

/**
 * Runs SonarQube Cloud analysis (`sonar-scanner`) and polls Quality Gate + open issues.
 * Resolves projectKey/org per repository (`sonar-project.properties` -> env -> git remote).
 */
export class SonarQubeClient {
  private readonly hostUrl = process.env.SONAR_HOST_URL || "https://sonarcloud.io";
  private readonly token = process.env.SONAR_TOKEN;

  async scanAndEvaluate(workspaceRoot: string, branch: string): Promise<SonarScanResult> {
    const { projectKey, org } = await resolveSonarTarget(workspaceRoot);
    const mockMode = process.env.NIGHTSHIFT_MOCK_MODE === "true" || !this.token || !projectKey;

    if (mockMode) {
      return {
        gateStatus: "OK",
        issues: [],
        mocked: true,
        findingsMarkdown: [
          `# SonarQube Cloud Scan — \`${branch}\` (Mock Mode)`,
          "",
          `- **Project Key:** \`${projectKey ?? "unconfigured"}\``,
          "- **Quality Gate:** `OK`",
          "- **Open Blocker/Critical Issues:** 0",
        ].join("\n"),
      };
    }

    const scannerArgs = [
      `-Dsonar.projectKey=${projectKey}`,
      ...(org ? [`-Dsonar.organization=${org}`] : []),
      `-Dsonar.host.url=${this.hostUrl}`,
      `-Dsonar.branch.name=${branch}`,
    ];
    const scannerEnv = { ...process.env, SONAR_TOKEN: this.token };

    let scannerNote = "";
    try {
      await execFileAsync(process.env.SONAR_SCANNER_BIN || "sonar-scanner", scannerArgs, {
        cwd: workspaceRoot,
        timeout: 10 * 60 * 1000,
        env: scannerEnv,
        shell: process.platform === "win32",
      });
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === "ENOENT") {
        try {
          await execFileAsync("npx", ["-y", "@sonar/scan", ...scannerArgs], {
            cwd: workspaceRoot,
            timeout: 10 * 60 * 1000,
            env: scannerEnv,
            shell: process.platform === "win32",
          });
        } catch (npxErr) {
          scannerNote = `> Note: Local scanner unavailable (${npxErr instanceof Error ? npxErr.message : String(npxErr)}); queried SonarQube Cloud API directly.`;
        }
      } else {
        scannerNote = `> Note: sonar-scanner exited with error (${err instanceof Error ? err.message : String(err)}); queried SonarQube Cloud API directly.`;
      }
    }

    const authHeader = `Basic ${Buffer.from(`${this.token}:`).toString("base64")}`;
    const gateRes = await fetch(
      `${this.hostUrl}/api/qualitygates/project_status?projectKey=${encodeURIComponent(projectKey)}&branch=${encodeURIComponent(branch)}`,
      { headers: { Authorization: authHeader } },
    );
    const gateJson = (await gateRes.json()) as {
      projectStatus?: { status?: "OK" | "ERROR" | "WARN" };
    };
    const gateStatus: "OK" | "ERROR" =
      gateJson.projectStatus?.status === "OK" ? "OK" : "ERROR";

    const issuesRes = await fetch(
      `${this.hostUrl}/api/issues/search?componentKeys=${encodeURIComponent(projectKey)}&resolved=false&ps=15`,
      { headers: { Authorization: authHeader } },
    );
    const issuesJson = (await issuesRes.json()) as { issues?: SonarIssue[] };
    const issues = issuesJson.issues ?? [];

    const findingsMarkdown = [
      `# SonarQube Cloud Scan — \`${branch}\``,
      "",
      `- **Project Key:** \`${projectKey}\``,
      `- **Quality Gate:** \`${gateStatus}\``,
      `- **Open Issues:** ${issues.length}`,
      ...(scannerNote ? ["", scannerNote] : []),
      "",
      ...issues.map(
        (i) => `- **[${i.severity}]** \`${i.component}:${i.line ?? 0}\` — ${i.message}`,
      ),
    ].join("\n");

    return { gateStatus, issues, findingsMarkdown };
  }
}
