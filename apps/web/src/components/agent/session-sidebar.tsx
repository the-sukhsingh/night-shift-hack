import type { AgentSessionSummary } from "@nightshift/protocol";
import { BubbleChatAddIcon, Delete02Icon, Edit02Icon, Search01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useBrowcodeStore } from "../../stores/browcode-store.js";
import { RenameField } from "./agent-header";

const DAY = 24 * 60 * 60 * 1000;

function groupLabel(updatedAt: number, now: number) {
  const startOfToday = new Date(now).setHours(0, 0, 0, 0);
  if (updatedAt >= startOfToday) return "Today";
  if (updatedAt >= startOfToday - DAY) return "Yesterday";
  if (updatedAt >= startOfToday - 7 * DAY) return "Previous 7 days";
  return "Older";
}

function StatusMark({ status }: { status: AgentSessionSummary["status"] }) {
  const label =
    status === "running" ? "Working" : status === "waiting_permission" ? "Waiting for you" : status === "error" ? "Error" : null;
  return (
    <span className="grid size-4 shrink-0 place-items-center" title={label ?? undefined} role={label ? "img" : undefined} aria-label={label ?? undefined}>
      <span
        className={cn(
          "size-1.5 rounded-full",
          status === "running" && "animate-pulse bg-primary",
          status === "waiting_permission" && "bg-warning",
          status === "error" && "bg-destructive",
          status === "idle" && "bg-transparent",
        )}
      />
    </span>
  );
}

function RowButton({ label, icon, onClick, danger }: { label: string; icon: IconSvgElement; onClick: () => void; danger?: boolean }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label={label}
            onClick={(e) => {
              e.stopPropagation();
              onClick();
            }}
            className={cn(
              "btn-tactile grid size-6 place-items-center rounded-md text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-primary",
              danger ? "hover:text-destructive" : "hover:text-foreground",
            )}
          />
        }
      >
        <HugeiconsIcon icon={icon} size={14} strokeWidth={1.5} />
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** The chats of the workspace: a fixed list with each chat's status. */
export function SessionSidebar({ onNavigate }: { onNavigate?: () => void }) {
  const sessions = useBrowcodeStore((s) => s.agentSessions);
  const activeId = useBrowcodeStore((s) => s.activeAgentSessionId);
  const queued = useBrowcodeStore((s) => s.queuedPrompts);
  const select = useBrowcodeStore((s) => s.selectAgentSession);
  const startNewChat = useBrowcodeStore((s) => s.startNewChat);
  const rename = useBrowcodeStore((s) => s.renameAgentSession);
  const remove = useBrowcodeStore((s) => s.deleteAgentSession);

  const [filter, setFilter] = React.useState("");
  const [renamingId, setRenamingId] = React.useState<string | null>(null);
  const [confirmId, setConfirmId] = React.useState<string | null>(null);

  const groups = React.useMemo(() => {
    const now = Date.now();
    const needle = filter.trim().toLowerCase();
    const shown = [...sessions]
      .filter((s) => !needle || s.title.toLowerCase().includes(needle))
      .sort((a, b) => b.updatedAt - a.updatedAt);
    const out: Array<{ label: string; items: AgentSessionSummary[] }> = [];
    for (const s of shown) {
      const label = groupLabel(s.updatedAt, now);
      const last = out[out.length - 1];
      if (last?.label === label) last.items.push(s);
      else out.push({ label, items: [s] });
    }
    return out;
  }, [sessions, filter]);

  return (
    <nav aria-label="Chats" className="flex h-full min-h-0 flex-col bg-surface">
      <div className="flex shrink-0 flex-col gap-2 p-2">
        <Button
          variant="outline"
          size="sm"
          className="h-8 w-full justify-start gap-2 px-2.5 text-sm"
          onClick={() => {
            startNewChat();
            onNavigate?.();
          }}
        >
          <HugeiconsIcon icon={BubbleChatAddIcon} size={16} strokeWidth={1.5} />
          New chat
        </Button>
        {sessions.length > 6 && (
          <label className="flex h-8 items-center gap-2 rounded-lg bg-control px-2.5 text-sm shadow-xs ring-1 ring-line focus-within:ring-2 focus-within:ring-primary">
            <HugeiconsIcon icon={Search01Icon} size={14} strokeWidth={1.5} className="shrink-0 text-muted-foreground" />
            <input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Search chats"
              aria-label="Search chats"
              className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground"
            />
          </label>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-2">
        {sessions.length === 0 && (
          <p className="px-2 py-6 text-center text-sm text-muted-foreground">No chats yet. Start one below.</p>
        )}
        {sessions.length > 0 && groups.length === 0 && (
          <p className="px-2 py-6 text-center text-sm text-muted-foreground">No chats match.</p>
        )}
        {groups.map((group) => (
          <section key={group.label} className="mb-2">
            <h2 className="px-2 pt-2 pb-1 text-xs font-medium text-muted-foreground">{group.label}</h2>
            <ul className="flex flex-col gap-0.5">
              {group.items.map((s) => {
                const active = s.id === activeId;
                const waiting = queued[s.id]?.length ?? 0;
                if (confirmId === s.id) {
                  return (
                    <li
                      key={s.id}
                      role="alertdialog"
                      aria-label={`Delete ${s.title}?`}
                      className="flex h-8 items-center gap-1 rounded-lg bg-danger-bg pr-1 pl-2.5 text-sm"
                    >
                      <span className="min-w-0 flex-1 truncate font-medium text-danger-fg" title={s.title}>
                        Delete chat?
                      </span>
                      <Button
                        size="xs"
                        variant="ghost"
                        className="h-6 shrink-0 px-2 text-xs text-foreground"
                        onClick={() => setConfirmId(null)}
                      >
                        Cancel
                      </Button>
                      <Button
                        size="xs"
                        variant="destructive"
                        className="h-6 shrink-0 px-2 text-xs"
                        onClick={() => {
                          setConfirmId(null);
                          void remove(s.id);
                        }}
                      >
                        Delete
                      </Button>
                    </li>
                  );
                }
                return (
                  <li
                    key={s.id}
                    className={cn(
                      "group/row relative flex h-8 items-center gap-1 rounded-lg pr-1 pl-1.5",
                      active ? "bg-surface-hover text-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    {renamingId === s.id ? (
                      <RenameField
                        initial={s.title}
                        onCommit={(title) => {
                          setRenamingId(null);
                          if (title && title !== s.title) void rename(s.id, title);
                        }}
                        onCancel={() => setRenamingId(null)}
                      />
                    ) : (
                      <>
                        <button
                          type="button"
                          aria-current={active ? "true" : undefined}
                          onClick={() => {
                            void select(s.id);
                            onNavigate?.();
                          }}
                          onDoubleClick={() => setRenamingId(s.id)}
                          className="flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-md text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-primary"
                        >
                          <StatusMark status={s.status} />
                          <span className={cn("min-w-0 flex-1 truncate", active && "font-medium")}>{s.title}</span>
                          {waiting > 0 && (
                            <span
                              className="shrink-0 rounded-full bg-muted px-1.5 text-xs text-muted-foreground tabular-nums group-hover/row:hidden"
                              title={`${waiting} queued`}
                            >
                              {waiting}
                            </span>
                          )}
                        </button>
                        <div className="hidden shrink-0 items-center group-focus-within/row:flex group-hover/row:flex">
                          <RowButton label="Rename chat" icon={Edit02Icon} onClick={() => setRenamingId(s.id)} />
                          <RowButton label="Delete chat" icon={Delete02Icon} danger onClick={() => setConfirmId(s.id)} />
                        </div>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </nav>
  );
}
