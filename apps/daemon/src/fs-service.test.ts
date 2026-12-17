import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DaemonServiceError, FsService } from "./fs-service.js";

describe("FsService & WorkspacePathJail", () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) await fs.rm(dir, { recursive: true, force: true });
    }
  });

  async function makeWorkspace() {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "browcode-fs-"));
    tempDirs.push(dir);
    return new FsService(dir);
  }

  it("blocks path traversal and absolute escapes", async () => {
    const svc = await makeWorkspace();
    await expect(svc.readFile({ path: "../outside.txt" })).rejects.toBeInstanceOf(
      DaemonServiceError,
    );
    await expect(svc.writeFile({ path: "../../evil.txt", content: "x" })).rejects.toMatchObject({
      code: "EACCES",
    });
  });

  it("supports create, list, read, write with optimistic mtime, rename, and delete", async () => {
    const svc = await makeWorkspace();
    await svc.create({ path: "src/hello.ts", type: "file", content: "export const a = 1;\n" });

    const list = await svc.listDir({ path: "" });
    expect(list.entries.map((e) => e.name)).toContain("src");

    const read = await svc.readFile({ path: "src/hello.ts" });
    expect(read.content).toBe("export const a = 1;\n");
    expect(read.isBinary).toBe(false);

    const updated = await svc.writeFile({
      path: "src/hello.ts",
      content: "export const a = 2;\n",
      expectedMtimeMs: read.mtimeMs,
    });
    expect(updated.size).toBeGreaterThan(0);

    // Stale expectedMtimeMs must raise CONFLICT
    await expect(
      svc.writeFile({
        path: "src/hello.ts",
        content: "stale",
        expectedMtimeMs: read.mtimeMs - 5000,
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });

    await svc.rename({ fromPath: "src/hello.ts", toPath: "src/world.ts" });
    const renamed = await svc.readFile({ path: "src/world.ts" });
    expect(renamed.content).toBe("export const a = 2;\n");

    await svc.delete({ path: "src/world.ts" });
    await expect(svc.stat("src/world.ts")).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("searches files and greps contents across workspace", async () => {
    const svc = await makeWorkspace();
    await svc.writeFile({ path: "a/alpha.ts", content: "const needle = 'hello';\n" });
    await svc.writeFile({ path: "b/beta.md", content: "Nothing here\n" });

    const files = await svc.searchFiles({ query: "alp" });
    expect(files.files).toEqual(["a/alpha.ts"]);

    await svc.writeFile({ path: "src/stores/browcode-store.ts", content: "" });
    await svc.writeFile({ path: "docs/the-story-of-something.md", content: "" });
    await svc.writeFile({ path: "src/settings/save-total.ts", content: "" });
    const ranked = await svc.searchFiles({ query: "store", limit: 3 });
    expect(ranked.files[0]).toBe("src/stores/browcode-store.ts");

    const grep = await svc.grep({ query: "needle" });
    expect(grep.matches).toHaveLength(1);
    expect(grep.matches[0]).toMatchObject({
      path: "a/alpha.ts",
      line: 1,
    });
  });
});
