import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import { promisify } from "node:util";
import type { GitFileChangeStatus, GitFileEntry, GitStatusResult } from "@nightshift/protocol";
import { DaemonServiceError, type WorkspacePathJail } from "./fs-service.js";

const execFileAsync = promisify(execFile);

/** Git operations scoped safely to the active workspace root. */
export class GitService {
  private hasGitCache: boolean | null = null;

  constructor(private readonly jail: WorkspacePathJail) {}

  async isAvailable(): Promise<boolean> {
    if (this.hasGitCache !== null) return this.hasGitCache;
    try {
      await execFileAsync("git", ["--version"]);
      this.hasGitCache = true;
    } catch {
      this.hasGitCache = false;
    }
    return this.hasGitCache;
  }

  async status(): Promise<GitStatusResult> {
    if (!(await this.isAvailable())) {
      return { isRepo: false, branch: null, ahead: 0, behind: 0, files: [] };
    }

    try {
      const { stdout } = await this.runGit(["status", "--porcelain=v2", "--branch", "-z"]);
      return parsePorcelainV2Z(stdout);
    } catch {
      return { isRepo: false, branch: null, ahead: 0, behind: 0, files: [] };
    }
  }

  async diff(params: { path: string; staged?: boolean }): Promise<{
    path: string;
    originalContent: string;
    modifiedContent: string;
    patch: string;
  }> {
    const absTarget = await this.jail.resolveTarget(params.path);
    const relPosix = this.jail.toRelativePosix(absTarget);

    let originalContent = "";
    let modifiedContent = "";
    let patch = "";

    if (params.staged) {
      originalContent = await this.gitShowOptional(`HEAD:${relPosix}`);
      modifiedContent = await this.gitShowOptional(`:${relPosix}`);
      patch = await this.runGitOptional(["diff", "--cached", "--", relPosix]);
    } else {
      originalContent =
        (await this.gitShowOptional(`:${relPosix}`)) || (await this.gitShowOptional(`HEAD:${relPosix}`));
      modifiedContent = await fs.readFile(absTarget, "utf8").catch(() => "");
      patch = await this.runGitOptional(["diff", "--", relPosix]);
    }

    return {
      path: relPosix,
      originalContent,
      modifiedContent,
      patch,
    };
  }

  async stage(paths: string[]): Promise<void> {
    const relPaths = await this.sanitizePaths(paths);
    await this.runGit(["add", "--", ...relPaths]);
  }

  async unstage(paths: string[]): Promise<void> {
    const relPaths = await this.sanitizePaths(paths);
    try {
      await this.runGit(["restore", "--staged", "--", ...relPaths]);
    } catch {
      // Fallback for repos without an initial commit
      await this.runGit(["rm", "--cached", "-r", "--", ...relPaths]);
    }
  }

  async discard(paths: string[]): Promise<void> {
    const relPaths = await this.sanitizePaths(paths);
    await this.runGit(["checkout", "--", ...relPaths]);
  }

  async commit(message: string): Promise<{ commitHash: string; summary: string }> {
    const trimmed = message.trim();
    if (!trimmed) {
      throw new DaemonServiceError("INVALID_ARGUMENT", "Commit message cannot be empty");
    }
    const { stdout } = await this.runGit(["commit", "-m", trimmed]);
    const hashRes = await this.runGit(["rev-parse", "--short", "HEAD"]);
    return {
      commitHash: hashRes.stdout.trim(),
      summary: stdout.trim().split(/\r?\n/)[0] ?? trimmed,
    };
  }

  async branches(): Promise<{ current: string | null; branches: string[] }> {
    try {
      const { stdout } = await this.runGit(["branch", "--list", "--format=%(HEAD)|%(refname:short)"]);
      let current: string | null = null;
      const branches: string[] = [];
      for (const line of stdout.split(/\r?\n/)) {
        if (!line) continue;
        const [head, name] = line.split("|");
        if (!name) continue;
        branches.push(name);
        if (head === "*") current = name;
      }
      return { current, branches };
    } catch {
      return { current: null, branches: [] };
    }
  }

  private async sanitizePaths(paths: string[]): Promise<string[]> {
    const out: string[] = [];
    for (const p of paths) {
      const abs = await this.jail.resolveTarget(p);
      out.push(this.jail.toRelativePosix(abs));
    }
    return out;
  }

  private async gitShowOptional(spec: string): Promise<string> {
    try {
      const { stdout } = await this.runGit(["show", spec]);
      return stdout;
    } catch {
      return "";
    }
  }

  private async runGitOptional(args: string[]): Promise<string> {
    try {
      const { stdout } = await this.runGit(args);
      return stdout;
    } catch {
      return "";
    }
  }

  private async runGit(args: string[]): Promise<{ stdout: string; stderr: string }> {
    try {
      return await execFileAsync("git", args, {
        cwd: this.jail.root,
        maxBuffer: 10 * 1024 * 1024,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new DaemonServiceError("GIT_ERROR", msg);
    }
  }
}

function parsePorcelainV2Z(raw: string): GitStatusResult {
  const tokens = raw.split("\0");
  let branch: string | null = null;
  let ahead = 0;
  let behind = 0;
  const files: GitFileEntry[] = [];

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (!token) continue;

    if (token.startsWith("# branch.head ")) {
      const name = token.slice("# branch.head ".length).trim();
      branch = name === "(detached)" ? "HEAD (detached)" : name;
      continue;
    }
    if (token.startsWith("# branch.ab ")) {
      const match = /\+(\d+)\s+-(\d+)/.exec(token);
      if (match) {
        ahead = Number(match[1]);
        behind = Number(match[2]);
      }
      continue;
    }
    if (token.startsWith("1 ")) {
      // 1 <XY> <sub> <mH> <mI> <mW> <hH> <hI> <path>
      const parts = token.split(" ");
      const xy = parts[1] ?? "..";
      const filePath = parts.slice(8).join(" ");
      files.push({
        path: filePath,
        staged: mapStatusChar(xy[0]),
        unstaged: mapStatusChar(xy[1]),
      });
      continue;
    }
    if (token.startsWith("2 ")) {
      // 2 <XY> <sub> <mH> <mI> <mW> <hH> <hI> <X><score> <path>\0<origPath>
      const parts = token.split(" ");
      const xy = parts[1] ?? "..";
      const filePath = parts.slice(9).join(" ");
      const origPath = tokens[i + 1];
      i += 1;
      files.push({
        path: filePath,
        origPath,
        staged: mapStatusChar(xy[0]),
        unstaged: mapStatusChar(xy[1]),
      });
      continue;
    }
    if (token.startsWith("u ")) {
      const parts = token.split(" ");
      const filePath = parts.slice(10).join(" ");
      files.push({
        path: filePath,
        staged: "conflicted",
        unstaged: "conflicted",
      });
      continue;
    }
    if (token.startsWith("? ")) {
      files.push({
        path: token.slice(2),
        unstaged: "untracked",
      });
    }
  }

  return { isRepo: true, branch, ahead, behind, files };
}

function mapStatusChar(ch: string | undefined): GitFileChangeStatus | undefined {
  switch (ch) {
    case "M":
      return "modified";
    case "A":
      return "added";
    case "D":
      return "deleted";
    case "R":
      return "renamed";
    case "C":
      return "copied";
    case "U":
      return "conflicted";
    default:
      return undefined;
  }
}
