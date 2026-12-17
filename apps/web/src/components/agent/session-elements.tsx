import { ArrowRight as ChevronRightIcon, ArrowMoveDownRight as CornerDownRightIcon, File as FileIcon, Flag as FlagIcon, Folder as FolderIcon, GitCompare as GitCompareIcon, CheckList as ListChecksIcon, ListBullet as ListTodoIcon, RotateLeft as RotateCcwIcon, Undo as Undo2Icon } from "@/components/icons/huge";
import * as React from "react";
import { ContextMeter } from "@/components/agents/context-meter";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { Marker, MarkerContent, MarkerIcon } from "@/components/ui/marker";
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
import { cn } from "@/lib/utils";
import {
  buildFileTree,
  type ChangedFile,
  type ContextUsage,
  type FileNode,
  formatTokens,
  type Todo,
} from "./agent-data";
import { PlanList } from "./message-parts";

/* ================================================================== */
/* Context: how much of the context window is used                     */
/* ================================================================== */

export function ContextIndicator({ usage, side = "bottom" }: { usage: ContextUsage | null; side?: "top" | "bottom" }) {
  const segments = React.useMemo(
    () =>
      usage
        ? [
            { key: "input", label: "Input", tokens: usage.input },
            { key: "output", label: "Output", tokens: usage.output },
            { key: "reasoning", label: "Reasoning", tokens: usage.reasoning },
            { key: "cache", label: "Cache", tokens: usage.cached },
          ].filter((s) => s.tokens > 0)
        : [],
    [usage],
  );
  if (!usage) return null;
  // The meter needs a window size; without one, show the raw token count.
  if (!usage.limit) {
    return (
      <span className="inline-flex h-10 shrink-0 items-center rounded-full px-3 text-sm font-medium text-muted-foreground tabular-nums @max-[30rem]:h-8 @max-[30rem]:px-2">
        {formatTokens(usage.used)} tokens
      </span>
    );
  }
  return <ContextMeter segments={segments} limit={usage.limit} formatTokens={formatTokens} side={side} align="end" />;
}
/* ================================================================== */
/* Queue: the agent's todo list, split into left and done              */
/* ================================================================== */

export function TodoQueue({ todos }: { todos: Todo[]; live?: boolean }) {
  if (todos.length === 0) return null;
  return <PlanList todos={todos} />;
}

/* ================================================================== */
/* File Tree: the files the agent changed                              */
/* ================================================================== */

export function ChangesTree({
  files,
  root,
  onOpenFile,
}: {
  files: ChangedFile[];
  root?: string;
  onOpenFile: (path: string) => void;
}) {
  const tree = React.useMemo(() => buildFileTree(files, root), [files, root]);
  if (files.length === 0) return null;
  const add = files.reduce((n, f) => n + f.additions, 0);
  const del = files.reduce((n, f) => n + f.deletions, 0);
  return (
    <Trace className="text-xs">
      <TraceCollapsible>
        <TraceCollapsibleTrigger>
          <TraceLine>
            <TraceIcon>
              <GitCompareIcon />
            </TraceIcon>
            <TraceTitle>
              Changed {files.length} file{files.length === 1 ? "" : "s"}
            </TraceTitle>
            {add + del > 0 && (
              <TraceDescription className="font-mono text-xs">
                <span className="text-success">+{add}</span> <span className="text-destructive">-{del}</span>
              </TraceDescription>
            )}
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent className="ml-0 max-h-52 overflow-y-auto overscroll-contain border-l-0 pl-0">
          <div className="flex flex-col">
            {tree.map((node) => (
              <FileTreeNode key={node.path} node={node} onOpenFile={onOpenFile} />
            ))}
          </div>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  );
}

function FileTreeNode({ node, onOpenFile }: { node: FileNode; onOpenFile: (path: string) => void }) {
  if (node.type === "folder") {
    return (
      <Collapsible defaultOpen>
        <CollapsibleTrigger
          render={
            <Button
              variant="ghost"
              size="xs"
              className="w-full justify-start font-normal text-muted-foreground aria-expanded:bg-transparent aria-expanded:hover:bg-muted"
            />
          }
        >
          <ChevronRightIcon className="transition-transform group-data-panel-open/button:rotate-90" />
          <FolderIcon />
          <span className="truncate">{node.name}</span>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="ml-3.5 flex flex-col border-l pl-1">
            {node.children.map((child) => (
              <FileTreeNode key={child.path} node={child} onOpenFile={onOpenFile} />
            ))}
          </div>
        </CollapsibleContent>
      </Collapsible>
    );
  }
  return (
    <Button
      variant="ghost"
      size="xs"
      className="w-full justify-start font-normal"
      onClick={() => onOpenFile(node.path)}
    >
      <FileIcon className="text-muted-foreground" />
      <span className="min-w-0 truncate">{node.name}</span>
      <span className="ml-auto shrink-0 font-mono text-[10.5px] tabular-nums">
        {node.file.additions > 0 && <span className="text-success">+{node.file.additions}</span>}{" "}
        {node.file.deletions > 0 && <span className="text-destructive">-{node.file.deletions}</span>}
      </span>
    </Button>
  );
}

/* ================================================================== */
/* Checkpoint: a point in the conversation you can return to           */
/* ================================================================== */

export function CheckpointMarker({
  label,
  onRestore,
  disabled,
}: {
  label: string;
  onRestore?: () => void;
  disabled?: boolean;
}) {
  return (
    <Marker variant="separator" className="min-h-7 py-1 text-xs">
      <MarkerContent className="inline-flex items-center gap-2">
        <MarkerIcon className="inline-grid place-items-center">
          <FlagIcon className="size-3.5" />
        </MarkerIcon>
        {label}
        {onRestore && (
          <Button
            size="xs"
            variant="outline"
            className="h-6 gap-1.5 px-2 text-xs font-normal text-muted-foreground hover:text-foreground"
            disabled={disabled}
            aria-label={`Restore to checkpoint: ${label}`}
            onClick={onRestore}
          >
            <RotateCcwIcon className="size-3.5" />
            Restore
          </Button>
        )}
      </MarkerContent>
    </Marker>
  );
}

export function RestoredMarker({ hidden, onUndo }: { hidden: number; onUndo: () => void }) {
  return (
    <Marker variant="separator" className="min-h-7 py-1 text-xs">
      <MarkerContent className="inline-flex items-center gap-2 text-warning-fg">
        Restored to checkpoint, {hidden} message{hidden === 1 ? "" : "s"} hidden
        <Button size="xs" variant="outline" className="h-6 gap-1.5 px-2 text-xs font-normal text-muted-foreground hover:text-foreground" onClick={onUndo}>
          <Undo2Icon className="size-3.5" />
          Undo
        </Button>
      </MarkerContent>
    </Marker>
  );
}

/* ================================================================== */
/* Suggestion: a short prompt you can send in one click                */
/* ================================================================== */

export function Suggestions({
  suggestions,
  onPick,
  disabled,
}: {
  suggestions: string[];
  onPick: (text: string) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex w-full max-w-72 flex-col gap-1">
      {suggestions.map((s) => (
        <Button
          key={s}
          variant="ghost"
          size="sm"
          className="h-auto w-full justify-start gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-normal whitespace-normal text-muted-foreground hover:text-foreground"
          disabled={disabled}
          onClick={() => onPick(s)}
        >
          <CornerDownRightIcon className="size-3.5 shrink-0 opacity-60" />
          {s}
        </Button>
      ))}
    </div>
  );
}