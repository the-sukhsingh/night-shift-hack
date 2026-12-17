import type { AgentMessage, AgentModelInfo, AgentToolCallPart } from "@nightshift/protocol";

/* ------------------------------------------------------------------ */
/* Tool classification                                                 */
/* ------------------------------------------------------------------ */

export function isEditTool(name: string) {
  return /^(edit|write|patch|multiedit|apply_patch)$/i.test(name);
}

export function isExploreTool(name: string) {
  return /^(read|view|grep|glob|list|ls|codesearch)$/i.test(name);
}

/* ------------------------------------------------------------------ */
/* URLs                                                                */
/* ------------------------------------------------------------------ */

export function extractUrls(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/https?:\/\/[^\s)>\]"'`]+/g)) {
    out.add(m[0].replace(/[.,;:]+$/, ""));
  }
  return [...out];
}

export function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** URLs the agent used for a reply: fetched pages and links in its text. */
export function messageSources(message: AgentMessage): string[] {
  const urls = new Set<string>();
  for (const p of message.parts) {
    if (p.partType === "tool" && /^(webfetch|websearch)$/i.test(p.toolName)) {
      const input = p.input as { url?: unknown } | undefined;
      if (typeof input?.url === "string") urls.add(input.url);
    }
    if (p.partType === "text") for (const u of extractUrls(p.text)) urls.add(u);
  }
  return [...urls];
}

/* ------------------------------------------------------------------ */
/* Todos (OpenCode todowrite)                                          */
/* ------------------------------------------------------------------ */

export interface Todo {
  id?: string;
  content: string;
  status: "pending" | "in_progress" | "completed" | "cancelled";
  priority?: string;
}

function normalizeTodos(value: unknown): Todo[] | null {
  if (!Array.isArray(value)) return null;
  const todos: Todo[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    if (typeof r.content !== "string") continue;
    const status =
      r.status === "in_progress" || r.status === "completed" || r.status === "cancelled"
        ? r.status
        : "pending";
    todos.push({
      id: typeof r.id === "string" ? r.id : undefined,
      content: r.content,
      status,
      priority: typeof r.priority === "string" ? r.priority : undefined,
    });
  }
  return todos;
}

export function parseTodos(part: AgentToolCallPart): Todo[] | null {
  const fromInput = normalizeTodos((part.input as { todos?: unknown } | undefined)?.todos);
  if (fromInput) return fromInput;
  if (part.output) {
    try {
      return normalizeTodos(JSON.parse(part.output));
    } catch {
      return null;
    }
  }
  return null;
}

/** The most recent todo list written in the session. */
export function latestTodos(messages: AgentMessage[]): Todo[] {
  for (let i = messages.length - 1; i >= 0; i--) {
    const parts = messages[i]!.parts;
    for (let j = parts.length - 1; j >= 0; j--) {
      const p = parts[j]!;
      if (p.partType === "tool" && p.toolName.toLowerCase() === "todowrite") {
        const todos = parseTodos(p);
        if (todos) return todos;
      }
    }
  }
  return [];
}

/* ------------------------------------------------------------------ */
/* Changed files                                                       */
/* ------------------------------------------------------------------ */

export interface ChangedFile {
  path: string;
  additions: number;
  deletions: number;
}

export function changedFiles(messages: AgentMessage[]): ChangedFile[] {
  const files = new Map<string, ChangedFile>();
  for (const m of messages) {
    for (const p of m.parts) {
      if (p.partType !== "tool" || !isEditTool(p.toolName) || p.status !== "completed") continue;
      const paths = p.diffs?.map((d) => d.path) ?? p.filePaths ?? [];
      for (const path of paths) {
        const entry = files.get(path) ?? { path, additions: 0, deletions: 0 };
        const patch = p.diffs?.find((d) => d.path === path)?.patch;
        if (patch) {
          for (const l of patch.split("\n")) {
            if (l.startsWith("+") && !l.startsWith("+++")) entry.additions++;
            else if (l.startsWith("-") && !l.startsWith("---")) entry.deletions++;
          }
        }
        files.set(path, entry);
      }
    }
  }
  return [...files.values()];
}

export type FileNode =
  | { type: "file"; name: string; path: string; file: ChangedFile }
  | { type: "folder"; name: string; path: string; children: FileNode[] };

export function buildFileTree(files: ChangedFile[], root?: string): FileNode[] {
  type Dir = { dirs: Map<string, Dir>; files: ChangedFile[] };
  const top: Dir = { dirs: new Map(), files: [] };
  for (const f of files) {
    const rel = relativize(f.path, root);
    const segs = rel.split(/[\\/]/).filter(Boolean);
    let dir = top;
    for (const seg of segs.slice(0, -1)) {
      let next = dir.dirs.get(seg);
      if (!next) {
        next = { dirs: new Map(), files: [] };
        dir.dirs.set(seg, next);
      }
      dir = next;
    }
    dir.files.push({ ...f, path: rel });
  }
  const toNodes = (dir: Dir, prefix: string): FileNode[] => {
    const nodes: FileNode[] = [];
    for (const [name, sub] of [...dir.dirs.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      // Collapse single-child folder chains: src/components/agent
      let label = name;
      let cur = sub;
      let path = prefix ? `${prefix}/${name}` : name;
      while (cur.files.length === 0 && cur.dirs.size === 1) {
        const [childName, child] = [...cur.dirs.entries()][0]!;
        label = `${label}/${childName}`;
        path = `${path}/${childName}`;
        cur = child;
      }
      nodes.push({ type: "folder", name: label, path, children: toNodes(cur, path) });
    }
    for (const f of dir.files.sort((a, b) => a.path.localeCompare(b.path))) {
      nodes.push({ type: "file", name: f.path.split("/").pop() ?? f.path, path: f.path, file: f });
    }
    return nodes;
  };
  return toNodes(top, "");
}

export function relativize(p: string, root?: string) {
  const norm = p.replace(/\\/g, "/");
  if (root) {
    const r = root.replace(/\\/g, "/").replace(/\/$/, "");
    if (norm.toLowerCase().startsWith(`${r.toLowerCase()}/`)) return norm.slice(r.length + 1);
  }
  return norm;
}

/* ------------------------------------------------------------------ */
/* Context window                                                      */
/* ------------------------------------------------------------------ */

export interface ContextUsage {
  used: number;
  limit?: number;
  input: number;
  output: number;
  reasoning: number;
  cached: number;
  cost: number;
  modelName?: string;
}

export function contextUsage(messages: AgentMessage[], models: AgentModelInfo[]): ContextUsage | null {
  let last: AgentMessage | undefined;
  let cost = 0;
  for (const m of messages) {
    if (m.role !== "assistant" || !m.usage) continue;
    cost += m.usage.cost ?? 0;
    const u = m.usage;
    if (u.input + u.output + u.reasoning + u.cacheRead > 0) last = m;
  }
  if (!last?.usage) return null;
  const u = last.usage;
  const model =
    models.find((x) => x.providerId === last!.providerId && x.modelId === last!.modelId) ??
    models.find((x) => x.modelId === last!.modelId);
  return {
    used: u.input + u.output + u.reasoning + u.cacheRead + u.cacheWrite,
    limit: model?.contextLimit,
    input: u.input,
    output: u.output,
    reasoning: u.reasoning,
    cached: u.cacheRead + u.cacheWrite,
    cost,
    modelName: model?.displayName,
  };
}

export function formatTokens(value: number) {
  if (value < 1000) return String(value);
  if (value < 1_000_000) return `${(value / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  return `${(value / 1_000_000).toFixed(2).replace(/\.?0+$/, "")}M`;
}

/* ------------------------------------------------------------------ */
/* Stack traces                                                        */
/* ------------------------------------------------------------------ */

export interface StackFrame {
  raw: string;
  name?: string;
  file?: string;
  line?: number;
  internal: boolean;
}

export function parseStack(text: string): { message: string; frames: StackFrame[] } | null {
  const lines = text.split("\n").map((l) => l.trim());
  const first = lines.findIndex((l) => /^at\s+\S/.test(l));
  if (first < 0) return null;
  const frames: StackFrame[] = [];
  for (const l of lines.slice(first)) {
    if (!/^at\s+/.test(l)) continue;
    const m = /^at\s+(?:(.+?)\s+\()?(.+?):(\d+)(?::\d+)?\)?$/.exec(l);
    frames.push({
      raw: l,
      name: m?.[1],
      file: m?.[2],
      line: m?.[3] ? Number(m[3]) : undefined,
      internal: /node_modules|node:|internal\//.test(l),
    });
  }
  if (frames.length < 2) return null;
  const message = lines.slice(0, first).filter(Boolean).slice(-3).join("\n") || "Error";
  return { message, frames };
}

/* ------------------------------------------------------------------ */
/* Test runner output (vitest / jest)                                  */
/* ------------------------------------------------------------------ */

export interface TestRun {
  total: number;
  failed: number;
  skipped: number;
  suites: Array<{ name: string; failed: boolean; count?: number; failures: string[] }>;
}

// biome-ignore lint: ANSI escape
const ANSI = /\x1b\[[0-9;]*m/g;

export function parseTestRun(raw: string): TestRun | null {
  const text = raw.replace(ANSI, "");
  let total = 0;
  let failed = 0;
  let skipped = 0;
  let found = false;

  // vitest: "Tests  1 failed | 5 passed | 2 skipped (8)"
  const vitest = /^\s*Tests\s+(.+?)\((\d+)\)\s*$/m.exec(text);
  if (vitest) {
    found = true;
    total = Number(vitest[2]);
    failed = Number(/(\d+) failed/.exec(vitest[1]!)?.[1] ?? 0);
    skipped = Number(/(\d+) (?:skipped|todo)/.exec(vitest[1]!)?.[1] ?? 0);
  }
  // jest: "Tests:       1 failed, 5 passed, 6 total"
  const jest = /^\s*Tests:\s+(.+?(\d+) total)/m.exec(text);
  if (!found && jest) {
    found = true;
    total = Number(jest[2]);
    failed = Number(/(\d+) failed/.exec(jest[1]!)?.[1] ?? 0);
    skipped = Number(/(\d+) skipped/.exec(jest[1]!)?.[1] ?? 0);
  }
  if (!found) return null;

  const suites = new Map<string, TestRun["suites"][number]>();
  for (const line of text.split("\n")) {
    const f = /^\s*(?:×|✗|FAIL)\s+(\S+\.(?:test|spec)\.[cm]?[jt]sx?)\s+>\s+(.+?)(?:\s+\d+ms)?$/.exec(line);
    if (f) {
      const suite = suites.get(f[1]!) ?? { name: f[1]!, failed: true, failures: [] };
      suite.failed = true;
      if (!suite.failures.includes(f[2]!)) suite.failures.push(f[2]!);
      suites.set(f[1]!, suite);
      continue;
    }
    const s = /^\s*(✓|√|❯|×|✗|FAIL|PASS)\s+(\S+\.(?:test|spec)\.[cm]?[jt]sx?)(?:\s+\((\d+) tests?)?/.exec(line);
    if (s) {
      const bad = s[1] === "❯" || s[1] === "×" || s[1] === "✗" || s[1] === "FAIL";
      const prev = suites.get(s[2]!);
      suites.set(s[2]!, {
        name: s[2]!,
        failed: bad || (prev?.failed ?? false),
        count: s[3] ? Number(s[3]) : prev?.count,
        failures: prev?.failures ?? [],
      });
      continue;
    }
  }
  return { total, failed, skipped, suites: [...suites.values()] };
}
