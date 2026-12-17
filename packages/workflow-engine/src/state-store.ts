import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { AgentRole, RunManifest, TaskItem, TaskStatus } from './types.js';

const SECRET_PATTERNS = [
  /(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{20,}/g,
  /(?:squ|sqp|sqa)_[A-Za-z0-9]{20,}/g,
  /sk-[A-Za-z0-9_-]{20,}/g,
  /https:\/\/discord(?:app)?\.com\/api\/webhooks\/[^\s)]+/g,
  /https:\/\/hooks\.slack\.com\/services\/[^\s)]+/g,
];

/** Scrubs accidental API tokens or webhook URLs before persisting state files. */
export function scrubSecrets(input: string): string {
  let out = input;
  for (const pattern of SECRET_PATTERNS) {
    out = out.replace(pattern, '[REDACTED_SECRET]');
  }
  return out;
}

/** Parses `.nightshift/runs/<run-id>/tasks.md` lines into structured TaskItems. */
export function parseTasksMarkdown(markdown: string): TaskItem[] {
  const items: TaskItem[] = [];
  const lineRe =
    /^- (\[ \]|\[\/\]|\[x\]|\[!\])\s+`([^`]+)`\s*\|\s*role:([a-z]+)\s*\|\s*([^|]+?)(?:\s*\|\s*deps:([^\s|]+))?(?:\s*\|\s*retries:(\d+)\/(\d+))?\s*$/;

  for (const rawLine of markdown.split(/\r?\n/)) {
    const match = lineRe.exec(rawLine.trim());
    if (!match) continue;
    const [, status, id, role, title, depsRaw, retriesRaw, maxRetriesRaw] = match;
    if (!status || !id || !role || !title) continue;
    items.push({
      id,
      status: status as TaskStatus,
      role: role as AgentRole,
      title: title.trim(),
      deps: depsRaw ? depsRaw.split(',').map((d) => d.trim()).filter(Boolean) : [],
      retries: retriesRaw ? Number.parseInt(retriesRaw, 10) : 0,
      maxRetries: maxRetriesRaw ? Number.parseInt(maxRetriesRaw, 10) : 3,
    });
  }
  return items;
}

/** Serializes TaskItems back into human- and agent-readable Markdown. */
export function serializeTasksMarkdown(runId: string, tasks: TaskItem[]): string {
  const header = `# Run Tasks — ${runId}\n\n`;
  const lines = tasks.map((t) => {
    const parts = [`- ${t.status} \`${t.id}\``, `role:${t.role}`, t.title];
    if (t.deps.length > 0) parts.push(`deps:${t.deps.join(',')}`);
    parts.push(`retries:${t.retries}/${t.maxRetries}`);
    return parts.join(' | ');
  });
  return header + lines.join('\n') + '\n';
}

/**
 * Dual-layer Filesystem-as-State store for `.nightshift/`.
 * Uses `.lock` + `.tmp.<pid>` + `fs.rename` for crash-safe atomic updates.
 */
export class StateStore {
  private readonly nightshiftDir: string;

  constructor(private readonly workspaceRoot: string) {
    this.nightshiftDir = path.join(workspaceRoot, '.nightshift');
  }

  get globalMemoryPath(): string {
    return path.join(this.nightshiftDir, 'memory.md');
  }

  runDir(runId: string): string {
    return path.join(this.nightshiftDir, 'runs', runId);
  }

  async initRun(manifest: RunManifest, initialTasks: TaskItem[]): Promise<void> {
    const dir = this.runDir(manifest.runId);
    await fs.mkdir(dir, { recursive: true });
    await this.ensureGlobalMemory();
    await this.atomicWrite(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', dir);
    await this.atomicWrite(path.join(dir, 'tasks.md'), serializeTasksMarkdown(manifest.runId, initialTasks), dir);
    await this.atomicWrite(
      path.join(dir, 'findings.md'),
      `# SonarQube & Verification Findings — ${manifest.runId}\n\n_No findings recorded yet._\n`,
      dir,
    );
  }

  async ensureGlobalMemory(): Promise<void> {
    await fs.mkdir(this.nightshiftDir, { recursive: true });
    try {
      await fs.access(this.globalMemoryPath);
    } catch {
      const initial = [
        '# Repository Memory (`.nightshift/memory.md`)',
        '',
        '## Architecture & Conventions',
        '- (Auto-populated by NightShift agents)',
        '',
        '## Known Quirks & Build Notes',
        '',
        '## Historical Remediation Patterns',
        '',
      ].join('\n');
      await this.atomicWrite(this.globalMemoryPath, initial, this.nightshiftDir);
    }
  }

  async readGlobalMemory(): Promise<string> {
    await this.ensureGlobalMemory();
    return fs.readFile(this.globalMemoryPath, 'utf8');
  }

  async appendGlobalMemory(entry: string): Promise<void> {
    const current = await this.readGlobalMemory();
    const sanitized = scrubSecrets(entry.trim());
    const updated = `${current.trimEnd()}\n- ${sanitized}\n`;
    await this.atomicWrite(this.globalMemoryPath, updated, this.nightshiftDir);
  }

  async readManifest(runId: string): Promise<RunManifest> {
    const raw = await fs.readFile(path.join(this.runDir(runId), 'manifest.json'), 'utf8');
    return JSON.parse(raw) as RunManifest;
  }

  async writeManifest(manifest: RunManifest): Promise<void> {
    const dir = this.runDir(manifest.runId);
    await this.atomicWrite(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', dir);
  }

  async readTasks(runId: string): Promise<TaskItem[]> {
    const raw = await fs.readFile(path.join(this.runDir(runId), 'tasks.md'), 'utf8');
    return parseTasksMarkdown(raw);
  }

  async writeTasks(runId: string, tasks: TaskItem[]): Promise<void> {
    const dir = this.runDir(runId);
    await this.atomicWrite(path.join(dir, 'tasks.md'), serializeTasksMarkdown(runId, tasks), dir);
  }

  async updateTaskStatus(runId: string, taskId: string, status: TaskStatus, incrementRetry = false): Promise<TaskItem[]> {
    const tasks = await this.readTasks(runId);
    const updated = tasks.map((t) =>
      t.id === taskId
        ? { ...t, status, retries: incrementRetry ? t.retries + 1 : t.retries }
        : t,
    );
    await this.writeTasks(runId, updated);
    return updated;
  }

  async nextRunnableTask(runId: string): Promise<TaskItem | undefined> {
    const tasks = await this.readTasks(runId);
    const doneIds = new Set(tasks.filter((t) => t.status === '[x]').map((t) => t.id));
    return tasks.find(
      (t) => t.status === '[ ]' && t.deps.every((dep) => doneIds.has(dep)),
    );
  }

  async writeFindings(runId: string, markdown: string): Promise<void> {
    const dir = this.runDir(runId);
    await this.atomicWrite(path.join(dir, 'findings.md'), scrubSecrets(markdown), dir);
  }

  async writeReport(runId: string, markdown: string): Promise<void> {
    const dir = this.runDir(runId);
    await this.atomicWrite(path.join(dir, 'report.md'), scrubSecrets(markdown), dir);
  }

  private async atomicWrite(targetPath: string, content: string, lockScopeDir: string): Promise<void> {
    const lockPath = path.join(lockScopeDir, '.lock');
    await this.acquireLock(lockPath);
    const tmpPath = `${targetPath}.tmp.${process.pid}.${Date.now()}`;
    try {
      await fs.writeFile(tmpPath, content, 'utf8');
      await this.renameWithRetry(tmpPath, targetPath);
    } finally {
      await fs.rm(tmpPath, { force: true }).catch(() => {});
      await fs.rm(lockPath, { force: true }).catch(() => {});
    }
  }

  private async renameWithRetry(src: string, dest: string, attempts = 6): Promise<void> {
    for (let i = 0; i < attempts; i++) {
      try {
        await fs.rename(src, dest);
        return;
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        if ((code === 'EPERM' || code === 'EBUSY' || code === 'EACCES') && i < attempts - 1) {
          await new Promise((r) => setTimeout(r, 20 * (i + 1)));
          continue;
        }
        throw err;
      }
    }
  }

  private async acquireLock(lockPath: string, timeoutMs = 5000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    let delay = 25;
    while (true) {
      try {
        const handle = await fs.open(lockPath, 'wx');
        await handle.close();
        return;
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        if (code !== 'EEXIST' || Date.now() >= deadline) {
          throw new Error(`Failed to acquire StateStore lock at ${lockPath}`);
        }
        await new Promise((r) => setTimeout(r, delay));
        delay = Math.min(delay * 2, 250);
      }
    }
  }
}
