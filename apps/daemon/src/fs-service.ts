import { execFile } from "node:child_process";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type { FileEntry, FsGrepMatch, FsWatchEvent } from "@nightshift/protocol";
import chokidar, { type FSWatcher } from "chokidar";

const execFileAsync = promisify(execFile);
const DEFAULT_MAX_READ_BYTES = 5 * 1024 * 1024;
const IGNORED_DIRS = new Set([".git", "node_modules", ".turbo", ".pnpm-store", "dist", ".output"]);

export class DaemonServiceError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "DaemonServiceError";
  }
}

/**
 * Resolves workspace-relative paths while blocking `..` traversal and symlink escapes.
 */
export class WorkspacePathJail {
  private rootRealPath: string;

  constructor(rootDir: string) {
    this.rootRealPath = fsSync.realpathSync(path.resolve(rootDir));
  }

  get root(): string {
    return this.rootRealPath;
  }

  setRoot(rootDir: string): void {
    this.rootRealPath = fsSync.realpathSync(path.resolve(rootDir));
  }

  /** Convert an absolute path under root into a POSIX workspace-relative path. */
  toRelativePosix(absPath: string): string {
    const rel = path.relative(this.rootRealPath, absPath);
    return rel.split(path.sep).join("/");
  }

  /** Resolve an existing path safely inside the workspace root. */
  async resolveExisting(relPath: string): Promise<string> {
    const candidate = this.resolveLexical(relPath);
    const real = await fs.realpath(candidate).catch(() => {
      throw new DaemonServiceError("ENOENT", `Path does not exist: ${relPath}`);
    });
    this.assertInsideRoot(real, relPath);
    return real;
  }

  /** Resolve a target path (which may not exist yet) by validating its nearest existing ancestor. */
  async resolveTarget(relPath: string): Promise<string> {
    const candidate = this.resolveLexical(relPath);
    const existingAncestor = await this.findNearestExistingAncestor(candidate);
    const realAncestor = await fs.realpath(existingAncestor);
    this.assertInsideRoot(realAncestor, relPath);

    // If the target itself exists and is a symlink, verify its target too
    try {
      const stat = await fs.lstat(candidate);
      if (stat.isSymbolicLink()) {
        const realTarget = await fs.realpath(candidate);
        this.assertInsideRoot(realTarget, relPath);
      }
    } catch {
      // Does not exist yet; ancestor check is sufficient
    }
    return candidate;
  }

  private resolveLexical(relPath: string): string {
    const cleaned = relPath.replace(/\\/g, "/").replace(/^\/+/, "");
    const resolved = path.resolve(this.rootRealPath, cleaned);
    this.assertInsideRoot(resolved, relPath);
    return resolved;
  }

  private assertInsideRoot(targetPath: string, originalInput: string): void {
    const rel = path.relative(this.rootRealPath, targetPath);
    if (rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
      throw new DaemonServiceError(
        "EACCES",
        `Path escapes workspace root: ${originalInput}`,
      );
    }
  }

  private async findNearestExistingAncestor(target: string): Promise<string> {
    let current = target;
    while (true) {
      try {
        await fs.lstat(current);
        return current;
      } catch {
        const parent = path.dirname(current);
        if (parent === current) return current;
        current = parent;
      }
    }
  }
}

/**
 * Workspace-jailed filesystem operations, search/grep (ripgrep with JS fallback),
 * and debounced chokidar watching.
 */
export class FsService {
  readonly jail: WorkspacePathJail;
  private watcher: FSWatcher | null = null;
  private hasRgCache: boolean | null = null;

  constructor(rootDir: string) {
    this.jail = new WorkspacePathJail(rootDir);
  }

  async hasRipgrep(): Promise<boolean> {
    if (this.hasRgCache !== null) return this.hasRgCache;
    try {
      await execFileAsync("rg", ["--version"]);
      this.hasRgCache = true;
    } catch {
      this.hasRgCache = false;
    }
    return this.hasRgCache;
  }

  async listDir(params: { path?: string; includeHidden?: boolean }): Promise<{
    path: string;
    entries: FileEntry[];
  }> {
    const rel = params.path ?? "";
    const absDir = await this.jail.resolveExisting(rel);
    const dirents = await fs.readdir(absDir, { withFileTypes: true });
    const includeHidden = params.includeHidden ?? true;

    const entries: FileEntry[] = [];
    for (const d of dirents) {
      if (!includeHidden && d.name.startsWith(".")) continue;
      if (d.name === ".git" && !rel) continue;

      const full = path.join(absDir, d.name);
      try {
        const stat = await fs.lstat(full);
        entries.push({
          name: d.name,
          path: this.jail.toRelativePosix(full),
          type: d.isDirectory() ? "dir" : d.isSymbolicLink() ? "symlink" : "file",
          size: stat.size,
          mtimeMs: stat.mtimeMs,
        });
      } catch {
        // Skip entries that vanish mid-scan
      }
    }

    entries.sort((a, b) => {
      if (a.type === "dir" && b.type !== "dir") return -1;
      if (a.type !== "dir" && b.type === "dir") return 1;
      return a.name.localeCompare(b.name);
    });

    return { path: rel, entries };
  }

  async stat(relPath: string): Promise<FileEntry & { isBinary?: boolean }> {
    const abs = await this.jail.resolveExisting(relPath);
    const st = await fs.stat(abs);
    return {
      name: path.basename(abs),
      path: this.jail.toRelativePosix(abs),
      type: st.isDirectory() ? "dir" : "file",
      size: st.size,
      mtimeMs: st.mtimeMs,
    };
  }

  async readFile(params: {
    path: string;
    encoding?: "utf8" | "base64";
    maxBytes?: number;
  }) {
    const abs = await this.jail.resolveExisting(params.path);
    const st = await fs.stat(abs);
    if (st.isDirectory()) {
      throw new DaemonServiceError("EISDIR", `Cannot read directory as file: ${params.path}`);
    }

    const limit = params.maxBytes ?? DEFAULT_MAX_READ_BYTES;
    const truncated = st.size > limit;
    const handle = await fs.open(abs, "r");
    try {
      const readLen = Math.min(st.size, limit);
      const buf = Buffer.alloc(readLen);
      if (readLen > 0) {
        await handle.read(buf, 0, readLen, 0);
      }

      const isBinary = detectBinary(buf);
      const encoding = params.encoding ?? "utf8";
      const content =
        encoding === "base64" ? buf.toString("base64") : isBinary ? "" : buf.toString("utf8");

      return {
        path: this.jail.toRelativePosix(abs),
        content,
        encoding,
        size: st.size,
        mtimeMs: st.mtimeMs,
        isBinary,
        truncated,
      };
    } finally {
      await handle.close();
    }
  }

  async writeFile(params: {
    path: string;
    content: string;
    encoding?: "utf8" | "base64";
    expectedMtimeMs?: number;
  }) {
    const abs = await this.jail.resolveTarget(params.path);
    if (params.expectedMtimeMs !== undefined) {
      try {
        const st = await fs.stat(abs);
        if (Math.abs(st.mtimeMs - params.expectedMtimeMs) > 1) {
          throw new DaemonServiceError(
            "CONFLICT",
            `File modified on disk since last read: ${params.path}`,
          );
        }
      } catch (err) {
        if (err instanceof DaemonServiceError) throw err;
      }
    }

    await fs.mkdir(path.dirname(abs), { recursive: true });
    const data =
      params.encoding === "base64"
        ? Buffer.from(params.content, "base64")
        : Buffer.from(params.content, "utf8");
    await fs.writeFile(abs, data);
    const st = await fs.stat(abs);

    return {
      path: this.jail.toRelativePosix(abs),
      size: st.size,
      mtimeMs: st.mtimeMs,
    };
  }

  async create(params: { path: string; type: "file" | "dir"; content?: string }): Promise<void> {
    const abs = await this.jail.resolveTarget(params.path);
    if (params.type === "dir") {
      await fs.mkdir(abs, { recursive: true });
      return;
    }
    await fs.mkdir(path.dirname(abs), { recursive: true });
    await fs.writeFile(abs, params.content ?? "", { encoding: "utf8", flag: "wx" });
  }

  async rename(params: { fromPath: string; toPath: string }): Promise<void> {
    const fromAbs = await this.jail.resolveExisting(params.fromPath);
    const toAbs = await this.jail.resolveTarget(params.toPath);
    await fs.mkdir(path.dirname(toAbs), { recursive: true });
    await fs.rename(fromAbs, toAbs);
  }

  async delete(params: { path: string; recursive?: boolean }): Promise<void> {
    const abs = await this.jail.resolveExisting(params.path);
    if (abs === this.jail.root) {
      throw new DaemonServiceError("EACCES", "Cannot delete workspace root");
    }
    await fs.rm(abs, { recursive: params.recursive ?? false, force: false });
  }

  async searchFiles(params: { query?: string; limit?: number }): Promise<{
    files: string[];
    truncated: boolean;
  }> {
    const limit = params.limit ?? 200;
    const query = (params.query ?? "").trim().toLowerCase();
    const allFiles = (await this.hasRipgrep())
      ? await this.listFilesRipgrep()
      : await this.listFilesFallback();

    const filtered = query ? rankFiles(query, allFiles) : allFiles;

    return {
      files: filtered.slice(0, limit),
      truncated: filtered.length > limit,
    };
  }

  async grep(params: {
    query: string;
    caseSensitive?: boolean;
    regex?: boolean;
    includeGlob?: string;
    maxResults?: number;
  }): Promise<{ matches: FsGrepMatch[]; truncated: boolean }> {
    const maxResults = params.maxResults ?? 200;
    if (await this.hasRipgrep()) {
      return this.grepRipgrep({ ...params, maxResults });
    }
    return this.grepFallback({ ...params, maxResults });
  }

  startWatcher(onEvents: (events: FsWatchEvent[]) => void): void {
    this.stopWatcher();
    let buffer: FsWatchEvent[] = [];
    let timer: ReturnType<typeof setTimeout> | null = null;

    const flush = () => {
      timer = null;
      if (buffer.length > 0) {
        const batch = buffer;
        buffer = [];
        onEvents(batch);
      }
    };

    const push = (kind: FsWatchEvent["kind"], absPath: string) => {
      const rel = this.jail.toRelativePosix(absPath);
      if (!rel || rel.startsWith("..")) return;
      buffer.push({ kind, path: rel });
      if (!timer) {
        timer = setTimeout(flush, 100);
      }
    };

    this.watcher = chokidar.watch(this.jail.root, {
      ignored: (target) => {
        const base = path.basename(target);
        return IGNORED_DIRS.has(base);
      },
      ignoreInitial: true,
      persistent: true,
    });

    this.watcher
      .on("add", (p) => push("add", p))
      .on("change", (p) => push("change", p))
      .on("unlink", (p) => push("unlink", p))
      .on("addDir", (p) => push("addDir", p))
      .on("unlinkDir", (p) => push("unlinkDir", p));
  }

  stopWatcher(): void {
    if (this.watcher) {
      void this.watcher.close();
      this.watcher = null;
    }
  }

  private async listFilesRipgrep(): Promise<string[]> {
    try {
      const { stdout } = await execFileAsync("rg", ["--files", "--hidden", "-g", "!.git"], {
        cwd: this.jail.root,
        maxBuffer: 10 * 1024 * 1024,
      });
      return stdout
        .split(/\r?\n/)
        .map((l) => l.trim().replace(/\\/g, "/"))
        .filter(Boolean);
    } catch {
      return this.listFilesFallback();
    }
  }

  private async listFilesFallback(maxFiles = 15_000): Promise<string[]> {
    const out: string[] = [];
    const walk = async (dir: string) => {
      if (out.length >= maxFiles) return;
      const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
      for (const entry of entries) {
        if (out.length >= maxFiles) break;
        if (IGNORED_DIRS.has(entry.name)) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          await walk(full);
        } else if (entry.isFile()) {
          out.push(this.jail.toRelativePosix(full));
        }
      }
    };
    await walk(this.jail.root);
    return out;
  }

  private async grepRipgrep(params: {
    query: string;
    caseSensitive?: boolean;
    regex?: boolean;
    includeGlob?: string;
    maxResults: number;
  }): Promise<{ matches: FsGrepMatch[]; truncated: boolean }> {
    const args = ["--json", "--line-number", "--column", "-g", "!.git"];
    if (!params.caseSensitive) args.push("-i");
    if (!params.regex) args.push("-F");
    if (params.includeGlob) args.push("-g", params.includeGlob);
    args.push("--", params.query, ".");

    const matches: FsGrepMatch[] = [];
    let truncated = false;

    try {
      const { stdout } = await execFileAsync("rg", args, {
        cwd: this.jail.root,
        maxBuffer: 10 * 1024 * 1024,
      });
      for (const line of stdout.split(/\r?\n/)) {
        if (!line) continue;
        const parsed = JSON.parse(line) as {
          type?: string;
          data?: {
            path?: { text?: string };
            line_number?: number;
            lines?: { text?: string };
            submatches?: Array<{ start?: number }>;
          };
        };
        if (parsed.type !== "match" || !parsed.data) continue;
        matches.push({
          path: (parsed.data.path?.text ?? "").replace(/^\.[\\/]/, "").replace(/\\/g, "/"),
          line: parsed.data.line_number ?? 1,
          column: (parsed.data.submatches?.[0]?.start ?? 0) + 1,
          lineText: (parsed.data.lines?.text ?? "").replace(/\r?\n$/, ""),
        });
        if (matches.length >= params.maxResults) {
          truncated = true;
          break;
        }
      }
    } catch (err) {
      // rg exits with code 1 when no matches exist
      const exitCode = (err as { code?: number }).code;
      if (exitCode !== 1) {
        return this.grepFallback(params);
      }
    }

    return { matches, truncated };
  }

  private async grepFallback(params: {
    query: string;
    caseSensitive?: boolean;
    regex?: boolean;
    includeGlob?: string;
    maxResults: number;
  }): Promise<{ matches: FsGrepMatch[]; truncated: boolean }> {
    const files = await this.listFilesFallback(5_000);
    const flags = params.caseSensitive ? "g" : "gi";
    const pattern = params.regex
      ? new RegExp(params.query, flags)
      : new RegExp(escapeRegex(params.query), flags);

    const matches: FsGrepMatch[] = [];
    let truncated = false;

    for (const relPath of files) {
      if (params.includeGlob && !simpleGlobMatch(params.includeGlob, relPath)) {
        continue;
      }
      const abs = path.join(this.jail.root, relPath);
      const st = await fs.stat(abs).catch(() => null);
      if (!st || st.size > 1024 * 1024) continue;

      const buf = await fs.readFile(abs).catch(() => null);
      if (!buf || detectBinary(buf)) continue;

      const lines = buf.toString("utf8").split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        const lineText = lines[i] ?? "";
        pattern.lastIndex = 0;
        const m = pattern.exec(lineText);
        if (m) {
          matches.push({
            path: relPath,
            line: i + 1,
            column: m.index + 1,
            lineText,
          });
          if (matches.length >= params.maxResults) {
            truncated = true;
            return { matches, truncated };
          }
        }
      }
    }

    return { matches, truncated };
  }
}

function detectBinary(buf: Buffer): boolean {
  const sampleLen = Math.min(buf.length, 4096);
  for (let i = 0; i < sampleLen; i++) {
    if (buf[i] === 0) return true;
  }
  return false;
}

/**
 * Score how well `filePath` matches `query`; lower is better, null means no match.
 * Filename matches beat directory matches, which beat loose subsequence matches,
 * so typing a file name puts that file first.
 */
function scoreFile(query: string, filePath: string): number | null {
  const lower = filePath.toLowerCase();
  const slash = lower.lastIndexOf("/");
  const base = lower.slice(slash + 1);
  const dot = base.lastIndexOf(".");
  const stem = dot > 0 ? base.slice(0, dot) : base;

  let score: number;
  if (base === query || stem === query) score = 0;
  else if (base.startsWith(query)) score = 1;
  else if (base.includes(query)) score = 2;
  else if (query.includes("/") && lower.endsWith(query)) score = 2;
  else if (lower.includes(`/${query}`) || lower.startsWith(query)) score = 3;
  else if (lower.includes(query)) score = 4;
  else if (fuzzyMatch(query, base)) score = 5;
  else if (fuzzyMatch(query, lower)) score = 6;
  else return null;

  // Hidden tool folders (.agents, .github, ...) rarely hold what people are looking for.
  if (lower.startsWith(".") || lower.includes("/.")) score += 0.5;
  return score;
}

function rankFiles(query: string, files: string[]): string[] {
  const scored: Array<{ file: string; score: number }> = [];
  for (const file of files) {
    const score = scoreFile(query, file);
    if (score !== null) scored.push({ file, score });
  }
  scored.sort(
    (a, b) => a.score - b.score || a.file.length - b.file.length || a.file.localeCompare(b.file),
  );
  return scored.map((s) => s.file);
}

function fuzzyMatch(query: string, target: string): boolean {
  if (target.includes(query)) return true;
  let qi = 0;
  for (let ti = 0; ti < target.length && qi < query.length; ti++) {
    if (target[ti] === query[qi]) qi++;
  }
  return qi === query.length;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function simpleGlobMatch(glob: string, filePath: string): boolean {
  const escaped = escapeRegex(glob).replace(/\\\*/g, ".*").replace(/\\\?/g, ".");
  return new RegExp(`^${escaped}$`, "i").test(filePath) || new RegExp(`${escaped}$`, "i").test(filePath);
}
