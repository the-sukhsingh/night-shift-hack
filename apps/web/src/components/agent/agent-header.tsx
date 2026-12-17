import type { AgentAdapterInfo, AgentSessionSummary } from "@nightshift/protocol";
import { RobotIcon as BotIcon, CheckIcon, CaretUpDownIcon as ChevronsUpDownIcon, ClockCounterClockwiseIcon as HistoryIcon } from "@phosphor-icons/react";
import { BubbleChatAddIcon, Delete02Icon, Edit02Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { AgentMenuBody } from "./agent-menu";
import { AgentLogo } from "./agent-logo";
import * as React from "react";

function StatusDot({ status }: { status: "ok" | "busy" | "off" }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "size-1.5 shrink-0 rounded-full",
        status === "ok" && "bg-success",
        status === "busy" && "animate-pulse bg-primary",
        status === "off" && "bg-muted-foreground/50",
      )}
    />
  );
}

export function AgentHeader({
  adapters,
  activeAdapterId,
  onSelectAdapter,
  onManageAgents,
  isRunning,
  sessions,
  activeSession,
  onSelectSession,
  onNewSession,
  onDeleteSession,
  onRenameSession,
  trailing,
}: {
  adapters: AgentAdapterInfo[];
  activeAdapterId: string;
  /** Set while the chat is empty; a chat with messages keeps its agent. */
  onSelectAdapter?: (adapterId: string) => void;
  /** Opens the Manage agents dialog. */
  onManageAgents?: () => void;
  isRunning: boolean;
  sessions: AgentSessionSummary[];
  activeSession: AgentSessionSummary | null;
  onSelectSession: (id: string) => void;
  onNewSession: () => void;
  onDeleteSession: (id: string) => void;
  onRenameSession: (id: string, title: string) => void;
  /** Extra controls shown before the chat actions, e.g. the context indicator. */
  trailing?: React.ReactNode;
}) {
  const activeAdapter = adapters.find((a) => a.id === activeAdapterId);
  const agentStatus = !activeAdapter?.available ? "off" : isRunning ? "busy" : "ok";
  const [renaming, setRenaming] = React.useState(false);
  // Leave rename mode when the user switches to another chat.
  React.useEffect(() => setRenaming(false), [activeSession?.id]);

  return (
    <div className="flex h-10 min-w-0 shrink-0 items-center gap-1 border-b px-1.5">
      {/* Agent picker */}
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="sm"
              className="h-7 shrink-0 gap-1.5 px-2 text-xs font-semibold"
              aria-label={`Agent: ${activeAdapter?.displayName ?? "OpenCode"}`}
            />
          }
        >
          <AgentLogo id={activeAdapterId} className="size-3.5" />
          {activeAdapter?.displayName ?? "OpenCode"}
          <StatusDot status={agentStatus} />
          <ChevronsUpDownIcon className="size-3 text-muted-foreground" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-72">
          <AgentMenuBody
            adapters={adapters}
            activeId={activeAdapterId}
            onSelect={onSelectAdapter}
            onManage={onManageAgents}
            label={onSelectAdapter ? "Agent for this chat" : "This chat's agent"}
          />
        </DropdownMenuContent>
      </DropdownMenu>

      <span className="shrink-0 text-muted-foreground/40" aria-hidden="true">
        /
      </span>

      {/* Session picker */}
      {renaming && activeSession ? (
        <RenameField
          initial={activeSession.title}
          onCommit={(title) => {
            setRenaming(false);
            if (title && title !== activeSession.title) onRenameSession(activeSession.id, title);
          }}
          onCancel={() => setRenaming(false)}
        />
      ) : (
        <SessionPicker
          sessions={sessions}
          activeSession={activeSession}
          onSelect={onSelectSession}
        />
      )}

      <div className="flex shrink-0 items-center">
        {trailing}
        <Tooltip>
          <TooltipTrigger
            render={
              <Button variant="ghost" size="icon-sm" aria-label="New chat" onClick={onNewSession} />
            }
          >
            <HugeiconsIcon icon={BubbleChatAddIcon} size={16} strokeWidth={1.5} />
          </TooltipTrigger>
          <TooltipContent>New chat</TooltipContent>
        </Tooltip>
        {activeSession && (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button variant="ghost" size="icon-sm" aria-label="Rename chat" onClick={() => setRenaming(true)} />
              }
            >
              <HugeiconsIcon icon={Edit02Icon} size={16} strokeWidth={1.5} />
            </TooltipTrigger>
            <TooltipContent>Rename chat</TooltipContent>
          </Tooltip>
        )}
        {activeSession && (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Delete chat"
                  className="hover:bg-destructive/15 hover:text-destructive"
                  onClick={() => onDeleteSession(activeSession.id)}
                />
              }
            >
              <HugeiconsIcon icon={Delete02Icon} size={16} strokeWidth={1.5} />
            </TooltipTrigger>
            <TooltipContent>Delete chat</TooltipContent>
          </Tooltip>
        )}
      </div>
    </div>
  );
}

function formatAgo(ts: number): string {
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 60) return "now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h`;
  return `${Math.round(h / 24)}d`;
}

function SessionPicker({
  sessions,
  activeSession,
  onSelect,
}: {
  sessions: AgentSessionSummary[];
  activeSession: AgentSessionSummary | null;
  onSelect: (id: string) => void;
}) {
  const [open, setOpen] = React.useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            className="h-7 min-w-0 flex-1 justify-start gap-1.5 px-2 text-xs font-normal text-muted-foreground hover:text-foreground"
            aria-label="Switch chat"
          />
        }
      >
        <HistoryIcon className="size-3.5" />
        <span className="min-w-0 flex-1 truncate text-left">{activeSession?.title ?? "No chat"}</span>
        <ChevronsUpDownIcon className="size-3" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-0">
        <Command>
          <CommandInput placeholder="Search chats…" />
          <CommandList>
            <CommandEmpty>No chats yet.</CommandEmpty>
            <CommandGroup heading="Recent">
              {sessions.map((s) => (
                <CommandItem
                  key={s.id}
                  value={`${s.title} ${s.id}`}
                  onSelect={() => {
                    onSelect(s.id);
                    setOpen(false);
                  }}
                >
                  <CheckIcon
                    className={cn("size-3.5", s.id === activeSession?.id ? "opacity-100" : "opacity-0")}
                  />
                  <span className="min-w-0 flex-1 truncate">{s.title}</span>
                  {s.status === "running" && <StatusDot status="busy" />}
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {formatAgo(s.updatedAt)}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

export function RenameField({
  initial,
  onCommit,
  onCancel,
}: {
  initial: string;
  onCommit: (title: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = React.useState(initial);
  // Enter and blur both commit; Escape cancels first, so blur after Escape must not commit.
  const done = React.useRef(false);
  const finish = (commit: boolean) => {
    if (done.current) return;
    done.current = true;
    if (commit) onCommit(value.trim());
    else onCancel();
  };
  return (
    <input
      autoFocus
      aria-label="Chat name"
      value={value}
      maxLength={200}
      onChange={(e) => setValue(e.target.value)}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={() => finish(true)}
      onKeyDown={(e) => {
        if (e.key === "Enter") finish(true);
        else if (e.key === "Escape") finish(false);
      }}
      className="h-7 min-w-0 flex-1 rounded-md bg-control px-2 text-sm shadow-xs ring-1 ring-line outline-none focus-visible:ring-2 focus-visible:ring-primary"
    />
  );
}
