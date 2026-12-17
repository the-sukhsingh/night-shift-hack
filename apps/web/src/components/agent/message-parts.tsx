import type { AgentMessagePart, AgentToolCallPart } from "@nightshift/protocol";
import { ArrowUpRight as ArrowUpRightIcon, Bot as BotIcon, Tick as CheckIcon, AlertCircle as CircleAlertIcon, CheckmarkCircle as CircleCheckIcon, DashedCircle as CircleDashedIcon, Record as CircleDotIcon, Circle as CircleIcon, CancelCircle as CircleXIcon, FileCode as FileCodeIcon, PencilEdit as FilePenIcon, TestTube as FlaskConicalIcon, FolderSearch as FolderSearchIcon, Globe as GlobeIcon, Layers as LayersIcon, Loading as LoaderCircleIcon, Route as RouteIcon, Search as SearchIcon, Terminal as TerminalIcon, Wrench as WrenchIcon, Cancel as XIcon } from "@/components/icons/huge";
import * as React from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from "@/components/ui/code-block";
import { AgentActivity, type AgentActivityItem } from "@/components/agents/agent-activity";
import { FileDiff, type FileDiffLine, type FileDiffProps } from "@/components/agents/file-diff";
import { TodoList, type TodoItem } from "@/components/agents/todo-list";
import { ToolResult, ToolResultOutput, type ToolResultStatus } from "@/components/agents/tool-result";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace";
import { useHighlightedCode } from "@/hooks/use-highlighted-code";
import { cn } from "@/lib/utils";
import {
  extractUrls,
  hostOf,
  isEditTool,
  isExploreTool,
  parseStack,
  parseTestRun,
  parseTodos,
  relativize,
  type Todo,
} from "./agent-data";

/** Workspace root, so absolute tool paths can be shown relative to it. */
export const WorkspaceRootContext = React.createContext<string | undefined>(undefined);

function useRel() {
  const root = React.useContext(WorkspaceRootContext);
  return (p: string) => relativize(p, root);
}

export type OpenFile = (filePath: string, line?: number) => void;
type Status = "running" | "error" | undefined;

function StatusIcon({ status }: { status: Status }) {
  if (status === "running") return <LoaderCircleIcon className="animate-spin" />;
  return status === "error" ? <CircleAlertIcon /> : <CircleCheckIcon />;
}

function toolStatus(part: AgentToolCallPart): Status {
  if (part.status === "error") return "error";
  if (part.status === "running" || part.status === "pending") return "running";
  if (part.exitCode !== undefined && part.exitCode !== 0) return "error";
  return undefined;
}

function str(input: unknown, ...keys: string[]): string | undefined {
  if (!input || typeof input !== "object") return undefined;
  const rec = input as Record<string, unknown>;
  for (const k of keys) {
    const v = rec[k];
    if (typeof v === "string" && v.trim()) return v;
  }
  return undefined;
}

/* ================================================================== */
/* Text + inline citations                                             */
/* ================================================================== */

type Children = React.ReactNode;

/** Runs plain strings through the inline renderer (file paths, bare URLs) and leaves elements alone. */
function linkifyText(children: Children, onOpenFile: OpenFile): Children {
  return React.Children.map(children, (child) => (typeof child === "string" ? renderInline(child, onOpenFile) : child));
}

/** True while a reply is streaming, read once when a block mounts so only new blocks animate in. */
const StreamingContext = React.createContext(false);

/** A block of a reply (paragraph, list item, heading, code). New ones rise in as they appear. */
function Fresh({
  as: Tag = "div",
  className,
  children,
}: {
  as?: React.ElementType;
  className?: string;
  children?: React.ReactNode;
}) {
  const streaming = React.useContext(StreamingContext);
  const [fresh] = React.useState(streaming);
  return <Tag className={cn(className, fresh && "block-in")}>{children}</Tag>;
}

/** Characters shown per millisecond are set from the backlog, so the text catches up smoothly. */
const CATCH_UP_MS = 420;
const FINISH_MS = 140;

/**
 * Reveals streamed text at a steady pace instead of in the bursts the network delivers it. The pace
 * follows the backlog (a big burst reveals faster, a trickle slower) and always lands on a word edge.
 */
function useSmoothText(text: string, active: boolean): string {
  const [length, setLength] = React.useState(() => (active ? 0 : text.length));
  const lengthRef = React.useRef(length);
  const textRef = React.useRef(text);
  const activeRef = React.useRef(active);
  textRef.current = text;
  activeRef.current = active;

  React.useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce || text.length < lengthRef.current) {
      lengthRef.current = text.length;
      setLength(text.length);
      return;
    }
    if (lengthRef.current >= text.length) return;

    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(64, now - last);
      last = now;
      const full = textRef.current;
      const backlog = full.length - lengthRef.current;
      if (backlog > 0) {
        const perMs = Math.max(activeRef.current ? 0.05 : 0.4, backlog / (activeRef.current ? CATCH_UP_MS : FINISH_MS));
        let next = Math.min(full.length, lengthRef.current + Math.max(1, Math.round(perMs * dt)));
        if (next < full.length) {
          // Stop after the word being revealed, not in the middle of it.
          const edge = full.slice(next, next + 14).search(/\s/);
          if (edge >= 0) next += edge + 1;
        }
        lengthRef.current = next;
        setLength(next);
      }
      if (lengthRef.current < textRef.current.length) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [text, active]);

  return text.slice(0, length);
}
/**
 * An assistant reply rendered as Markdown (GitHub flavour): headings, lists, bold, tables and
 * fenced code. File paths and inline code that look like paths open the file; links show as citations.
 */
export function MessageText({
  text,
  onOpenFile,
  streaming = false,
}: {
  text: string;
  onOpenFile: OpenFile;
  /** While true, text is revealed at a steady pace and new blocks rise in. */
  streaming?: boolean;
}) {
  // The components must keep their identity while text streams in; a new `p` on
  // every chunk would remount the paragraphs and replay every word's animation.
  const textRef = React.useRef(text);
  textRef.current = text;
  const openRef = React.useRef(onOpenFile);
  openRef.current = onOpenFile;
  const components = React.useMemo<Components>(() => {
    const onOpenFile: OpenFile = (...args) => openRef.current(...args);
    const urlsOf = () => extractUrls(textRef.current);
    const linkify = (children: Children, open: OpenFile) => linkifyText(children, open);
    const heading = ({ children }: { children?: Children }) => (
      <Fresh as="h3" className="mt-1 text-sm font-semibold text-foreground first:mt-0">{linkify(children, onOpenFile)}</Fresh>
    );
    return {
      p: ({ children }) => <Fresh as="p" className="wrap-break-word">{linkify(children, onOpenFile)}</Fresh>,
      h1: heading,
      h2: heading,
      h3: heading,
      h4: heading,
      h5: heading,
      h6: heading,
      strong: ({ children }) => <strong className="font-semibold text-foreground">{linkify(children, onOpenFile)}</strong>,
      em: ({ children }) => <em>{linkify(children, onOpenFile)}</em>,
      ul: ({ children }) => <ul className="flex list-disc flex-col gap-1 pl-5 marker:text-muted-foreground">{children}</ul>,
      ol: ({ children }) => <ol className="flex list-decimal flex-col gap-1 pl-5 marker:text-muted-foreground">{children}</ol>,
      li: ({ children }) => <Fresh as="li" className="pl-0.5 wrap-break-word [&>ol]:mt-1 [&>ul]:mt-1">{linkify(children, onOpenFile)}</Fresh>,
      blockquote: ({ children }) => <blockquote className="border-l-2 border-border pl-3 text-muted-foreground">{children}</blockquote>,
      hr: () => <hr className="border-border" />,
      a: ({ href, children }) => {
        if (href && /^https?:\/\//.test(href)) {
          const label = typeof children === "string" && children !== href ? children : undefined;
          const urls = urlsOf();
          return <InlineCitation url={href} label={label} index={urls.indexOf(href) + 1 || urls.length + 1} />;
        }
        return <span>{children}</span>;
      },
      // Inline code; fenced blocks are taken over by `pre` below.
      code: ({ children }) => <>{renderInline(`\`${String(children ?? "")}\``, onOpenFile)}</>,
      pre: ({ children }) => {
        const el = React.Children.toArray(children)[0] as React.ReactElement<{ className?: string; children?: Children }> | undefined;
        const lang = /language-(\S+)/.exec(el?.props.className ?? "")?.[1] ?? "";
        const code = String(el?.props.children ?? "").replace(/\n$/, "");
        return (
          <Fresh>
            <HighlightedCode code={code} language={lang} />
          </Fresh>
        );
      },
      table: ({ children }) => (
        <div className="overflow-x-auto rounded-lg ring-1 ring-border [&_tr:last-child_td]:border-b-0">
          <table className="w-full border-collapse text-left text-sm">{children}</table>
        </div>
      ),
      th: ({ children }) => <th className="border-b border-border bg-muted/50 px-3 py-1.5 font-semibold">{linkify(children, onOpenFile)}</th>,
      td: ({ children }) => <td className="border-b border-border px-3 py-1.5 align-top">{linkify(children, onOpenFile)}</td>,
    };
  }, []);

  const shown = useSmoothText(text, streaming);

  return (
    <StreamingContext.Provider value={streaming}>
      <div className="flex min-w-0 flex-col gap-2.5 text-sm leading-relaxed">
        <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
          {shown}
        </ReactMarkdown>
      </div>
    </StreamingContext.Provider>
  );
}
function HighlightedCode({ code, language }: { code: string; language: string }) {
  const lines = useHighlightedCode(code, language || "text");
  return (
    <CodeBlock size="sm">
      {language ? (
        <CodeBlockHeader>
          <CodeBlockTitle className="font-mono text-xs font-normal text-muted-foreground">{language}</CodeBlockTitle>
          <CodeBlockActions>
            <CodeBlockCopyButton value={code} />
          </CodeBlockActions>
        </CodeBlockHeader>
      ) : (
        <CodeBlockActions>
          <CodeBlockCopyButton value={code} />
        </CodeBlockActions>
      )}
      <CodeBlockContent className="max-h-80">
        {lines.map((line, i) => (
          <CodeBlockLine key={i}>{line}</CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
  );
}

const INLINE_RE =
  /(\[[^\]\n]+\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s)>\]]+|`[^`\n]+`|(?:[\w.-]+\/)+[\w.-]+\.[A-Za-z0-9]+(?::\d+)?)/g;

function renderInline(text: string, onOpenFile: OpenFile) {
  const out: React.ReactNode[] = [];
  let last = 0;
  let citation = 0;
  for (const match of text.matchAll(INLINE_RE)) {
    const idx = match.index ?? 0;
    if (idx > last) out.push(text.slice(last, idx));
    const token = match[0];
    const md = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(token);
    if (md) {
      citation += 1;
      out.push(<InlineCitation key={idx} url={md[2]!} label={md[1]!} index={citation} />);
    } else if (/^https?:\/\//.test(token)) {
      citation += 1;
      out.push(<InlineCitation key={idx} url={token} index={citation} />);
    } else {
      const clean = token.replace(/^`|`$/g, "");
      const pm = /^((?:[\w.-]+\/)*[\w.-]+\.[A-Za-z0-9]+)(?::(\d+))?$/.exec(clean);
      if (pm && (clean.includes("/") || token.startsWith("`"))) {
        const filePath = pm[1]!;
        const line = pm[2] ? Number(pm[2]) : undefined;
        out.push(
          <button
            key={idx}
            type="button"
            data-file-link=""
            onClick={() => onOpenFile(filePath, line)}
            className="rounded-sm bg-secondary px-1 font-mono text-xs text-info-fg underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            {clean}
          </button>,
        );
      } else if (token.startsWith("`")) {
        out.push(
          <code key={idx} className="rounded-sm bg-secondary px-1 font-mono text-xs">
            {clean}
          </code>,
        );
      } else {
        out.push(token);
      }
    }
    last = idx + token.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** Inline Citation: a source in the sentence that opens on hover. */
function InlineCitation({ url, label, index }: { url: string; label?: string; index: number }) {
  const host = hostOf(url);
  return (
    <HoverCard>
      <HoverCardTrigger
        delay={150}
        closeDelay={100}
        href={url}
        target="_blank"
        rel="noreferrer"
        className="rounded-sm text-foreground underline decoration-muted-foreground/40 underline-offset-3 hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        {label ?? host}
        <sup className="ml-0.5 text-[11px] text-muted-foreground tabular-nums">{index}</sup>
      </HoverCardTrigger>
      <HoverCardContent className="flex w-72 flex-col gap-1 text-xs">
        <span className="flex items-center gap-1.5 font-medium">
          <GlobeIcon className="size-3.5 text-muted-foreground" />
          {host}
        </span>
        <span className="break-all text-muted-foreground">{url}</span>
      </HoverCardContent>
    </HoverCard>
  );
}

/* ================================================================== */
/* Steps: reasoning and exploration fold into beUI Agent Activity      */
/* ================================================================== */

function isRichTool(part: AgentToolCallPart) {
  const n = part.toolName.toLowerCase();
  return (
    n === "todowrite" ||
    n === "todoread" ||
    n === "task" ||
    n === "webfetch" ||
    n === "websearch" ||
    n === "bash" ||
    n === "shell" ||
    isEditTool(part.toolName) ||
    part.status === "error"
  );
}

/**
 * The step rows of a turn. Reasoning and read/search tools collapse into one
 * Agent Activity stream; tools with their own output (shell, edits, plans) render
 * as their own blocks in between.
 */
/**
 * The title and the rest of a reasoning part. Reasoning summaries usually open with a bold or
 * heading line ("**Checking the diff**"); otherwise the first sentence is the title.
 */
function splitThought(text: string): { title?: string; body: string } {
  const t = text.trim();
  const marked = /^(?:\*\*(.+?)\*\*|#{1,6}\s+(.+?))\s*(?:\n|$)/.exec(t);
  if (marked) return { title: (marked[1] ?? marked[2] ?? "").trim() || undefined, body: t.slice(marked[0].length).trim() };
  const firstLine = t.split("\n")[0] ?? "";
  const sentence = /^(.{1,90}?[.!?])(?:\s|$)/.exec(firstLine)?.[1] ?? firstLine;
  const title = sentence.length > 64 ? `${sentence.slice(0, 61).trimEnd()}…` : sentence.replace(/[.:]$/, "");
  const body = sentence.length > 64 ? t : t.slice(sentence.length).trim();
  return { title: title || undefined, body };
}

/**
 * The collapsed group's line: the latest thought's title, "Used 3 tools", or both,
 * instead of beUI's "0 tool calls, 1 message".
 */
function activitySummary(items: AgentActivityItem[]): string {
  const tools = items.filter((i) => i.type === "tool").length;
  let lastTitle: string | undefined;
  for (const i of items) if (i.type === "trace" && i.kind === "thinking") lastTitle = String(i.label);
  const used = `used ${tools} tool${tools === 1 ? "" : "s"}`;
  if (tools === 0) return lastTitle ?? "Thought";
  if (!lastTitle) return used.charAt(0).toUpperCase() + used.slice(1);
  return `${lastTitle}, ${used}`;
}

export function StepList({
  parts,
  streaming,
  onOpenFile,
}: {
  parts: AgentMessagePart[];
  streaming: boolean;
  onOpenFile: OpenFile;
}) {
  const rel = useRel();
  const lastPart = parts[parts.length - 1];
  const out: React.ReactNode[] = [];
  let group: AgentActivityItem[] = [];
  let working = false;
  // A run of edits or of shell commands in a row folds into one group.
  let batch: { kind: BatchKind; parts: AgentToolCallPart[] } | null = null;

  const flushBatch = () => {
    if (!batch) return;
    const first = batch.parts[0]!;
    if (batch.parts.length === 1) {
      out.push(<ToolRow key={first.callId} part={first} onOpenFile={onOpenFile} />);
    } else {
      out.push(<ToolBatch key={`b-${first.callId}`} kind={batch.kind} parts={batch.parts} onOpenFile={onOpenFile} />);
    }
    batch = null;
  };

  const flush = () => {
    flushBatch();
    if (group.length === 0) return;
    out.push(
      <AgentActivity
        key={`a-${group[0]!.id}`}
        items={group}
        contentType="mixed"
        status={working ? "working" : "complete"}
        summary={activitySummary(group)}
        defaultOpen={false}
      />,
    );
    group = [];
    working = false;
  };

  parts.forEach((part, i) => {
    if (part.partType === "text") return;
    if (part.partType === "reasoning") {
      // Some models keep their reasoning private and send an empty part; there is nothing to show.
      if (!part.text.trim()) return;
      flushBatch();
      const live = streaming && part === lastPart;
      working ||= live;
      const { title, body } = splitThought(part.text);
      const id = part.partId || `r${i}`;
      group.push({ id, type: "trace", kind: "thinking", label: title ?? (live ? "Thinking" : "Thought") });
      if (body) {
        group.push({
          id: `${id}-body`,
          type: "text",
          content: <span className="block pl-6.5 text-sm whitespace-pre-wrap">{body}</span>,
        });
      }
      return;
    }
    if (part.partType !== "tool") return;
    if (isRichTool(part)) {
      const kind = batchKind(part);
      if (kind && batch?.kind === kind) {
        batch.parts.push(part);
        return;
      }
      flush();
      if (kind) {
        batch = { kind, parts: [part] };
        return;
      }
      out.push(<ToolRow key={part.callId || `t${i}`} part={part} onOpenFile={onOpenFile} />);
      return;
    }
    flushBatch();
    const live = toolStatus(part) === "running";
    working ||= live;
    const subject = part.title ?? str(part.input, "filePath", "path", "pattern", "query", "url") ?? part.toolName;
    const file = part.filePaths?.[0];
    const label = rel(subject);
    group.push({
      id: part.callId || `t${i}`,
      type: "tool",
      action: /read|view/.test(part.toolName) ? "read" : part.toolName,
      target: file ? (
        <button type="button" data-file-link="" onClick={() => onOpenFile(file)} className="font-mono hover:underline">
          {label}
        </button>
      ) : (
        <span className="font-mono">{label}</span>
      ),
    });
  });
  flush();

  return <div className="flex min-w-0 flex-col gap-1">{out}</div>;
}

type BatchKind = "edit" | "shell";

/** Edits and plain shell commands can be batched; test runs, stack traces and errors keep their own rows. */
function batchKind(part: AgentToolCallPart): BatchKind | null {
  const name = part.toolName.toLowerCase();
  if (part.status === "error") return null;
  if (isEditTool(part.toolName) && (part.diffs?.length ?? 0) > 0) return "edit";
  if ((name === "bash" || name === "shell") && !parseTestRun(`${part.output ?? ""}`)) return "shell";
  return null;
}

/** "Edited home-hero.tsx 3 times", "Edited 4 files" or "Ran 3 commands", opening to the rows. */
function ToolBatch({ kind, parts, onOpenFile }: { kind: BatchKind; parts: AgentToolCallPart[]; onOpenFile: OpenFile }) {
  const rel = useRel();
  const [open, setOpen] = React.useState(false);
  const running = parts.some((p) => toolStatus(p) === "running");
  const files = [...new Set(parts.flatMap((p) => p.diffs?.map((d) => d.path) ?? []))];
  const label =
    kind === "shell"
      ? `${running ? "Running" : "Ran"} ${parts.length} commands`
      : files.length === 1
        ? `${running ? "Editing" : "Edited"} ${rel(files[0]!).split("/").pop()} ${parts.length} times`
        : `${running ? "Editing" : "Edited"} ${files.length} files`;
  const diffs = kind === "edit" ? parts.flatMap((p) => p.diffs ?? []) : [];
  return (
    <div className="flex min-w-0 flex-col">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="group flex h-8 w-fit max-w-full items-center gap-2 rounded-md text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary"
      >
        <span className="grid size-4 shrink-0 place-items-center [&>svg]:size-4">
          {running ? <LoaderCircleIcon className="animate-spin" /> : kind === "shell" ? <TerminalIcon /> : <FilePenIcon />}
        </span>
        <span className="truncate">{label}</span>
        {diffs.length > 0 && <DiffStat diffs={diffs} />}
        <svg
          viewBox="0 0 16 16"
          aria-hidden="true"
          className={cn("size-3.5 shrink-0 transition-transform duration-150 motion-reduce:transition-none", open && "rotate-180")}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="m4 6 4 4 4-4" />
        </svg>
      </button>
      {open && (
        <div className="flex min-w-0 flex-col gap-0.5 pl-6">
          {parts.map((p) => (
            <ToolRow key={p.callId} part={p} onOpenFile={onOpenFile} />
          ))}
        </div>
      )}
    </div>
  );
}

/* ================================================================== */
/* Tool dispatcher                                                     */
/* ================================================================== */

export function ToolRow({ part, onOpenFile }: { part: AgentToolCallPart; onOpenFile: OpenFile }) {
  const name = part.toolName.toLowerCase();
  if (name === "todowrite" || name === "todoread") return <PlanRow part={part} />;
  if (name === "task") return <SubagentRow part={part} />;
  if (name === "webfetch" || name === "websearch") return <WebRow part={part} />;
  if (name === "bash" || name === "shell") {
    const text = `${part.output ?? ""}\n${part.error ?? ""}`;
    if (part.status !== "running" && parseTestRun(text)) return <TestResultsRow part={part} />;
    if (part.status === "error" && parseStack(part.error ?? "")) {
      return <StackTraceRow title={str(part.input, "command") ?? "command"} stack={part.error!} onOpenFile={onOpenFile} />;
    }
    return <TerminalRow part={part} />;
  }
  if (part.status === "error" && parseStack(part.error ?? "")) {
    return <StackTraceRow title={part.toolName} stack={part.error!} onOpenFile={onOpenFile} />;
  }
  return <GenericToolRow part={part} onOpenFile={onOpenFile} />;
}

/* ---------------- Terminal ---------------- */

function TerminalRow({ part }: { part: AgentToolCallPart }) {
  const command = str(part.input, "command") ?? part.title ?? "command";
  const raw = toolStatus(part);
  const status: ToolResultStatus = raw === "running" ? "running" : raw === "error" ? "error" : "success";
  const output = part.status === "error" ? (part.error ?? "") : (part.output ?? "");
  return (
    <ToolResult
      tool="Shell"
      title={<span className="font-mono">{command}</span>}
      status={status}
      kind="terminal"
      meta={part.exitCode ? `exit ${part.exitCode}` : undefined}
      copyText={output || undefined}
      defaultOpen={false}
      collapseOnComplete={false}
      maxHeight={256}
    >
      <ToolResultOutput language="text">{output.trim() ? output : "(no output)"}</ToolResultOutput>
    </ToolResult>
  );
}

/* ---------------- Test Results ---------------- */

function TestResultsRow({ part }: { part: AgentToolCallPart }) {
  const run = parseTestRun(`${part.output ?? ""}\n${part.error ?? ""}`)!;
  const command = str(part.input, "command") ?? "tests";
  const failed = run.failed > 0;
  const counts = [
    `${run.total} test${run.total === 1 ? "" : "s"}`,
    run.failed > 0 && `${run.failed} failed`,
    run.skipped > 0 && `${run.skipped} skipped`,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <TraceCollapsible defaultOpen={false}>
      <TraceCollapsibleTrigger>
        <TraceLine status={failed ? "error" : undefined}>
          <TraceIcon>
            <FlaskConicalIcon />
          </TraceIcon>
          <TraceTitle>Ran {counts}</TraceTitle>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent keepMounted className="flex flex-col gap-2">
        <span className="font-mono text-xs">$ {command}</span>
        <Trace className="gap-1.5">
          {run.suites.map((suite) => (
            <TraceCollapsible key={suite.name} defaultOpen={false}>
              <TraceCollapsibleTrigger>
                <TraceLine status={suite.failed ? "error" : undefined}>
                  <TraceIcon>{suite.failed ? <XIcon /> : <CheckIcon />}</TraceIcon>
                  <TraceTitle className="font-mono text-[11.5px]">{suite.name}</TraceTitle>
                  {suite.count !== undefined && <TraceDescription>{suite.count} tests</TraceDescription>}
                </TraceLine>
              </TraceCollapsibleTrigger>
              <TraceCollapsibleContent keepMounted>
                <Trace className="gap-1">
                  {suite.failures.length === 0 && (
                    <TraceLine>
                      <TraceIcon>
                        <CircleCheckIcon />
                      </TraceIcon>
                      <TraceTitle>All passed</TraceTitle>
                    </TraceLine>
                  )}
                  {suite.failures.map((f) => (
                    <TraceLine key={f} status="error">
                      <TraceIcon>
                        <XIcon />
                      </TraceIcon>
                      <TraceTitle>{f}</TraceTitle>
                    </TraceLine>
                  ))}
                </Trace>
              </TraceCollapsibleContent>
            </TraceCollapsible>
          ))}
          {run.skipped > 0 && (
            <TraceLine status="pending">
              <TraceIcon>
                <CircleDashedIcon />
              </TraceIcon>
              <TraceTitle>{run.skipped} skipped</TraceTitle>
            </TraceLine>
          )}
        </Trace>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

/* ---------------- Stack Trace ---------------- */

function StackTraceRow({ title, stack, onOpenFile }: { title: string; stack: string; onOpenFile: OpenFile }) {
  const parsed = parseStack(stack)!;
  const app = parsed.frames.filter((f) => !f.internal);
  const internal = parsed.frames.filter((f) => f.internal);
  return (
    <TraceCollapsible defaultOpen={false}>
      <TraceCollapsibleTrigger>
        <TraceLine status="error">
          <TraceIcon>
            <CircleXIcon />
          </TraceIcon>
          <TraceTitle>
            Failed <span className="font-mono text-[11.5px]">{title}</span>
          </TraceTitle>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent className="flex flex-col gap-2">
        <p className="font-mono text-[11.5px] break-words text-destructive">{parsed.message}</p>
        <Trace className="gap-1">
          {app.map((f, i) => {
            const line = (
              <TraceLine>
                <TraceIcon>
                  <FileCodeIcon />
                </TraceIcon>
                <TraceTitle className="font-mono text-[11.5px]">
                  {f.name ? `${f.name} ` : ""}
                  <span className="text-muted-foreground">
                    {f.file}:{f.line}
                  </span>
                </TraceTitle>
              </TraceLine>
            );
            return f.file && !/^([a-z]:)?[\\/]/i.test(f.file) ? (
              <button key={i} type="button" data-file-link="" onClick={() => onOpenFile(f.file!, f.line)}>
                {line}
              </button>
            ) : (
              <React.Fragment key={i}>{line}</React.Fragment>
            );
          })}
          {internal.length > 0 && (
            <TraceCollapsible>
              <TraceCollapsibleTrigger>
                <TraceLine>
                  <TraceIcon>
                    <LayersIcon />
                  </TraceIcon>
                  <TraceTitle>{internal.length} framework frames</TraceTitle>
                </TraceLine>
              </TraceCollapsibleTrigger>
              <TraceCollapsibleContent>
                <ol className="flex flex-col gap-1 overflow-x-auto rounded-md bg-muted p-2.5 font-mono text-xs">
                  {internal.map((f, i) => (
                    <li key={i} className="whitespace-nowrap">
                      {f.raw}
                    </li>
                  ))}
                </ol>
              </TraceCollapsibleContent>
            </TraceCollapsible>
          )}
        </Trace>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

/* ---------------- Plan (todowrite) ---------------- */

function planItems(todos: Todo[]): TodoItem[] {
  return todos.map((t) => ({
    id: t.id || t.content,
    title: t.content,
    status: t.status === "in_progress" ? "in-progress" : t.status,
  }));
}

/** The agent's plan as a beUI Todo List. */
export function PlanList({ todos }: { todos: Todo[] }) {
  const items = React.useMemo(() => planItems(todos), [todos]);
  return <TodoList items={items} title="Plan" defaultOpen={false} collapseOnComplete={false} />;
}

function PlanRow({ part }: { part: AgentToolCallPart }) {
  const todos = parseTodos(part);
  if (!todos || todos.length === 0) return <GenericToolRow part={part} onOpenFile={() => {}} />;
  return <PlanList todos={todos} />;
}

/* ---------------- Subagent (task) ---------------- */

function SubagentRow({ part }: { part: AgentToolCallPart }) {
  const status = toolStatus(part);
  const agent = str(part.input, "subagent_type") ?? "general";
  const description = str(part.input, "description") ?? part.title ?? "subtask";
  const prompt = str(part.input, "prompt");
  const steps = part.subtasks ?? [];
  const [open, setOpen] = React.useState<boolean>();

  return (
    <TraceCollapsible open={open ?? false} onOpenChange={setOpen}>
      <TraceCollapsibleTrigger>
        <TraceLine status={status}>
          <TraceIcon>{status === "running" ? <LoaderCircleIcon className="animate-spin" /> : <BotIcon />}</TraceIcon>
          <TraceTitle className="shrink-0">
            {status === "running" ? "Running" : status === "error" ? "Failed" : "Ran"} {agent} agent
          </TraceTitle>
          <TraceDescription className="min-w-0 shrink truncate">{description}</TraceDescription>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent keepMounted className="flex flex-col gap-2.5">
        {prompt && <p className="line-clamp-3 text-xs italic">{prompt}</p>}
        {steps.length > 0 && (
          <Trace className="gap-1">
            {steps.map((s, i) => (
              <TraceLine
                key={i}
                status={s.status === "running" ? "running" : s.status === "error" ? "error" : s.status === "pending" ? "pending" : undefined}
              >
                <TraceIcon>
                  {s.status === "running" ? <LoaderCircleIcon className="animate-spin" /> : s.status === "error" ? <CircleAlertIcon /> : <CircleCheckIcon />}
                </TraceIcon>
                <TraceTitle className="font-mono text-[11.5px]">{s.title ?? s.tool}</TraceTitle>
              </TraceLine>
            ))}
          </Trace>
        )}
        {part.output && (
          <p className="text-xs whitespace-pre-wrap text-foreground/90">{part.output.replace(/<\/?task_result>/g, "").trim()}</p>
        )}
        {part.error && <p className="font-mono text-[11.5px] text-destructive">{part.error}</p>}
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

/* ---------------- Web fetch / search ---------------- */

function WebRow({ part }: { part: AgentToolCallPart }) {
  const status = toolStatus(part);
  const url = str(part.input, "url");
  const query = str(part.input, "query");
  const links = url ? [url] : extractUrls(part.output ?? "").slice(0, 8);
  const verb = status === "running" ? (url ? "Fetching" : "Searching") : status === "error" ? "Failed to fetch" : url ? "Fetched" : "Searched the web for";
  return (
    <TraceCollapsible>
      <TraceCollapsibleTrigger>
        <TraceLine status={status}>
          <TraceIcon>{status === "running" ? <LoaderCircleIcon className="animate-spin" /> : <GlobeIcon />}</TraceIcon>
          <TraceTitle className="shrink-0">{verb}</TraceTitle>
          <TraceDescription className="min-w-0 shrink truncate">{url ? hostOf(url) : query}</TraceDescription>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent>
        <Trace className="gap-1">
          {links.map((l) => (
            <a key={l} href={l} target="_blank" rel="noreferrer">
              <TraceLine>
                <TraceTitle>
                  {hostOf(l)}
                  <span className="text-muted-foreground/70"> {new URL(l).pathname}</span>
                  <span className="sr-only"> (opens in a new tab)</span>
                </TraceTitle>
                <TraceIcon>
                  <ArrowUpRightIcon />
                </TraceIcon>
              </TraceLine>
            </a>
          ))}
          {part.error && <p className="font-mono text-[11.5px] text-destructive">{part.error}</p>}
        </Trace>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

/* ---------------- Sources ---------------- */

export function Sources({ urls }: { urls: string[] }) {
  if (urls.length === 0) return null;
  return (
    <Trace className="text-xs">
      <TraceCollapsible>
        <TraceCollapsibleTrigger>
          <TraceLine>
            <TraceIcon>
              <GlobeIcon />
            </TraceIcon>
            <TraceTitle>
              Used {urls.length} source{urls.length === 1 ? "" : "s"}
            </TraceTitle>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <Trace className="gap-1">
            {urls.map((u) => (
              <a key={u} href={u} target="_blank" rel="noreferrer">
                <TraceLine>
                  <TraceTitle>
                    {hostOf(u)}
                    <span className="sr-only"> (opens in a new tab)</span>
                  </TraceTitle>
                  <TraceIcon>
                    <ArrowUpRightIcon />
                  </TraceIcon>
                </TraceLine>
              </a>
            ))}
          </Trace>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  );
}

/* ---------------- Generic tool (edits, MCP, everything else) ---------------- */

const statusVerb: Record<AgentToolCallPart["status"], string> = {
  pending: "Waiting",
  running: "Running",
  completed: "Ran",
  error: "Failed",
};

function GenericToolRow({ part, onOpenFile }: { part: AgentToolCallPart; onOpenFile: OpenFile }) {
  const [open, setOpen] = React.useState(false);
  const status = toolStatus(part);
  const rel = useRel();
  const edit = isEditTool(part.toolName);
  const rawSubject =
    part.title ?? str(part.input, "filePath", "path", "pattern", "query", "url", "description") ?? part.filePaths?.[0];
  const subject = rawSubject ? rel(rawSubject) : undefined;
  const verb = edit ? (status === "running" ? "Editing" : status === "error" ? "Failed to edit" : "Edited") : statusVerb[part.status];
  const hasDetails = part.input !== undefined || !!part.output || !!part.error || (part.diffs?.length ?? 0) > 0;

  // Edits with diffs render as beUI File Diff blocks, which are their own disclosures.
  if (edit && part.diffs && part.diffs.length > 0) {
    return (
      <div className="flex min-w-0 flex-col gap-2">
        {part.diffs.map((d, i) => (
          <DiffBlock key={`${d.path}:${i}`} diff={d} running={status === "running"} onOpenFile={onOpenFile} />
        ))}
        {part.error && <ToolBlock title="Error" value={part.error} destructive />}
      </div>
    );
  }

  const line = (
    <TraceLine status={status}>
      <TraceIcon>
        {status === "running" ? <LoaderCircleIcon className="animate-spin" /> : status === "error" ? <CircleXIcon /> : edit ? <FilePenIcon /> : <WrenchIcon />}
      </TraceIcon>
      <TraceTitle className="shrink-0">
        {verb}
        {!edit && <span className="font-mono text-xs"> {part.toolName}</span>}
      </TraceTitle>
      {subject && <TraceDescription className="min-w-0 shrink truncate font-mono text-xs">{subject}</TraceDescription>}
      {edit && part.diffs && <DiffStat diffs={part.diffs} />}
    </TraceLine>
  );

  if (!hasDetails) return line;
  return (
    <TraceCollapsible open={open} onOpenChange={setOpen}>
      <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
      <TraceCollapsibleContent className="flex flex-col gap-2 text-xs">
        {part.diffs?.map((d, i) => <DiffBlock key={`${d.path}:${i}`} diff={d} running={status === "running"} onOpenFile={onOpenFile} />)}
        {!part.diffs && part.input !== undefined && <ToolBlock title="Input" value={JSON.stringify(part.input, null, 2)} />}
        {part.output && !edit && <ToolBlock title="Output" value={part.output} />}
        {part.error && <ToolBlock title="Error" value={part.error} destructive />}
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

function DiffStat({ diffs }: { diffs: NonNullable<AgentToolCallPart["diffs"]> }) {
  let add = 0;
  let del = 0;
  for (const d of diffs) {
    if (d.patch) {
      for (const l of d.patch.split("\n")) {
        if (l.startsWith("+") && !l.startsWith("+++")) add++;
        else if (l.startsWith("-") && !l.startsWith("---")) del++;
      }
    }
  }
  if (add + del === 0) return null;
  return (
    <span className="shrink-0 font-mono text-xs tabular-nums">
      <span className="text-success">+{add}</span> <span className="text-destructive">-{del}</span>
    </span>
  );
}

function ToolBlock({ title, value, destructive }: { title: string; value: string; destructive?: boolean }) {
  return (
    <CodeBlock size="sm" variant={destructive ? "destructive" : "default"}>
      <CodeBlockHeader>
        <CodeBlockTitle>{title}</CodeBlockTitle>
        <CodeBlockActions>
          <CodeBlockCopyButton value={value} />
        </CodeBlockActions>
      </CodeBlockHeader>
      <CodeBlockContent wrap className="max-h-48 text-[11.5px]">
        {value}
      </CodeBlockContent>
    </CodeBlock>
  );
}

function diffLines(diff: NonNullable<AgentToolCallPart["diffs"]>[number]): FileDiffLine[] {
  const out: FileDiffLine[] = [];
  let oldN = 1;
  let newN = 1;
  const push = (type: FileDiffLine["type"], content: string, oldLine?: number, newLine?: number) =>
    out.push({ id: `l${out.length}`, type, oldLine, newLine, content });
  if (diff.patch) {
    const rows = diff.patch.split("\n");
    rows.forEach((l, i) => {
      const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(l);
      if (hunk) {
        oldN = Number(hunk[1]);
        newN = Number(hunk[2]);
        return;
      }
      if (l.startsWith("+++") || l.startsWith("---") || l.startsWith("Index:") || l.startsWith("====") || l.startsWith("\\")) return;
      if (l === "" && i === rows.length - 1) return;
      if (l.startsWith("+")) push("added", l.slice(1), undefined, newN++);
      else if (l.startsWith("-")) push("removed", l.slice(1), oldN++, undefined);
      else push("context", l.startsWith(" ") ? l.slice(1) : l, oldN++, newN++);
    });
  } else {
    if (diff.before !== undefined) for (const l of diff.before.slice(0, 2000).split("\n")) push("removed", l, oldN++);
    if (diff.after !== undefined) for (const l of diff.after.slice(0, 2000).split("\n")) push("added", l, undefined, newN++);
  }
  return out;
}

function diffLanguage(path: string): FileDiffProps["language"] {
  if (/\.tsx?$/.test(path)) return path.endsWith("x") ? "tsx" : "typescript";
  if (/\.json$/.test(path)) return "json";
  if (/\.(sh|bash)$/.test(path)) return "bash";
  return "text";
}

function DiffBlock({
  diff,
  running,
  onOpenFile,
}: {
  diff: NonNullable<AgentToolCallPart["diffs"]>[number];
  running: boolean;
  onOpenFile: OpenFile;
}) {
  const rel = useRel();
  const lines = React.useMemo(() => diffLines(diff), [diff]);
  return (
    <FileDiff
      file={
        <button type="button" data-file-link="" onClick={() => onOpenFile(diff.path)} className="font-mono hover:underline">
          {rel(diff.path)}
        </button>
      }
      lines={lines}
      status={running ? "streaming" : "complete"}
      language={diffLanguage(diff.path)}
      copyText={diff.patch}
      defaultOpen={false}
      collapseOnComplete={false}
      maxHeight={224}
    />
  );
}