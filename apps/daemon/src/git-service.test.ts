import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { WorkspacePathJail } from "./fs-service.js";
import { GitService } from "./git-service.js";

const execFileAsync = promisify(execFile);

describe("GitService", () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) {
        await fs
          .rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
          .catch(() => {});
      }
    }
  });

  it("tracks status, diff, staging, and commits in a real git repo", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "browcode-git-"));
    tempDirs.push(dir);

    await execFileAsync("git", ["init", "-b", "main"], { cwd: dir });
    await execFileAsync("git", ["config", "user.email", "test@browcode.dev"], { cwd: dir });
    await execFileAsync("git", ["config", "user.name", "Browcode Test"], { cwd: dir });

    await fs.writeFile(path.join(dir, "README.md"), "hello\n", "utf8");
    await execFileAsync("git", ["add", "README.md"], { cwd: dir });
    await execFileAsync("git", ["commit", "-m", "init"], { cwd: dir });

    await fs.writeFile(path.join(dir, "README.md"), "hello world\n", "utf8");
    await fs.writeFile(path.join(dir, "new.txt"), "brand new\n", "utf8");

    const git = new GitService(new WorkspacePathJail(dir));
    const st1 = await git.status();
    expect(st1.isRepo).toBe(true);
    expect(st1.branch).toBe("main");
    expect(st1.files).toEqual(
      expect.arrayContaining([
        { path: "README.md", staged: undefined, unstaged: "modified" },
        { path: "new.txt", unstaged: "untracked" },
      ]),
    );

    const diff = await git.diff({ path: "README.md", staged: false });
    expect(diff.originalContent).toBe("hello\n");
    expect(diff.modifiedContent).toBe("hello world\n");

    await git.stage(["README.md", "new.txt"]);
    const commit = await git.commit("update readme");
    expect(commit.commitHash.length).toBeGreaterThanOrEqual(4);

    const st2 = await git.status();
    expect(st2.files).toHaveLength(0);

    const branches = await git.branches();
    expect(branches.current).toBe("main");
    expect(branches.branches).toContain("main");
  }, 15_000);
});
