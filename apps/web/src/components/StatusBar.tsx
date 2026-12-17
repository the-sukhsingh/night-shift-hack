import * as React from "react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { detectMonacoLanguage } from "../lib/language.js";
import { useBrowcodeStore } from "../stores/browcode-store.js";
import { BoltBarIcon, BranchIcon, LockBarIcon, SparkIcon } from "./icons/bar-icons.js";

function Divider() {
  return <span className="h-3 w-px shrink-0 bg-border-strong" aria-hidden="true" />;
}

/** A status bar item: plain text, or a button when it does something. */
function Item({
  onClick,
  tip,
  className,
  children,
}: {
  onClick?: () => void;
  tip?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  const base = "flex h-5 items-center gap-1.5 rounded-sm px-1.5 whitespace-nowrap";
  const el = onClick ? (
    <button
      type="button"
      onClick={onClick}
      className={cn(base, "btn-tactile outline-none hover:bg-surface-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary", className)}
    />
  ) : (
    <div className={cn(base, className)} />
  );
  if (!tip) return React.cloneElement(el, undefined, children);
  return (
    <Tooltip>
      <TooltipTrigger render={el}>{children}</TooltipTrigger>
      <TooltipContent side="top">{tip}</TooltipContent>
    </Tooltip>
  );
}

function capitalize(value: string) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export function StatusBar() {
  const connectionState = useBrowcodeStore((s) => s.connectionState);
  const sessionInfo = useBrowcodeStore((s) => s.sessionInfo);
  const gitStatus = useBrowcodeStore((s) => s.gitStatus);
  const tabs = useBrowcodeStore((s) => s.tabs);
  const activeTabPath = useBrowcodeStore((s) => s.activeTabPath);
  const agentSessions = useBrowcodeStore((s) => s.agentSessions);
  const activeAgentSessionId = useBrowcodeStore((s) => s.activeAgentSessionId);
  const agentMode = useBrowcodeStore((s) => s.agentMode);
  const setLeftPanel = useBrowcodeStore((s) => s.setLeftPanel);
  const appMode = useBrowcodeStore((s) => s.appMode);

  // Agent mode shows chats only, so details of the open file are left out.
  const activeTab = appMode === "ide" ? (tabs.find((t) => t.path === activeTabPath) ?? null) : null;
  const activeSession = agentSessions.find((s) => s.id === activeAgentSessionId) ?? null;
  const lineCount = activeTab ? activeTab.content.split(/\r?\n/).length : 0;
  const language = activeTab ? detectMonacoLanguage(activeTab.path) : null;

  const isConnected = connectionState.status === "connected";
  const isWebRtc = isConnected && connectionState.mode === "webrtc";
  const agentRunning = activeSession?.status === "running";
  const changed = gitStatus?.files.length ?? 0;

  return (
    <TooltipProvider>
      <footer className="flex h-7 shrink-0 select-none items-center justify-between gap-3 border-t border-border bg-surface px-1.5 text-xs tabular-nums text-muted-foreground">
        <div className="flex min-w-0 items-center gap-0.5">
          <Item
            tip={
              isConnected
                ? isWebRtc
                  ? "Direct peer-to-peer connection"
                  : "Connected through the relay"
                : `Connection: ${connectionState.status}`
            }
          >
            <span
              className={cn(
                "size-2 rounded-full",
                isConnected ? (isWebRtc ? "bg-success" : "bg-info") : "animate-pulse bg-warning",
              )}
            />
            <span className="font-medium text-foreground">
              {isConnected ? (isWebRtc ? "Peer-to-peer" : "Relay") : capitalize(connectionState.status)}
            </span>
          </Item>

          <Item tip="All traffic is end-to-end encrypted" className="hidden text-success-fg sm:flex">
            <LockBarIcon className="size-3.5" />
            Encrypted
          </Item>

          {gitStatus?.isRepo && gitStatus.branch && (
            <>
              <Divider />
              <Item onClick={() => setLeftPanel("git")} tip="Open source control">
                <BranchIcon className="size-3.5" />
                <span className="max-w-40 truncate font-mono">{gitStatus.branch}</span>
                {changed > 0 && (
                  <span className="rounded-sm bg-warning/15 px-1 font-mono text-warning-fg">{changed}</span>
                )}
              </Item>
            </>
          )}
        </div>

        <div className="flex min-w-0 items-center gap-0.5">
          {activeTab && (
            <>
              <div className="hidden items-center gap-0.5 md:flex">
                <Item>{lineCount} lines</Item>
                {language && <Item className="text-foreground">{capitalize(language)}</Item>}
                <Item>UTF-8</Item>
              </div>
              <Divider />
            </>
          )}

          <Item tip={agentMode === "yolo" ? "Agent runs tools without asking" : "Agent asks before editing or running commands"}>
            <SparkIcon className={cn("size-3.5", agentRunning ? "animate-pulse text-primary" : "text-muted-foreground")} />
            <span className={cn(agentRunning && "font-medium text-primary")}>
              {agentRunning ? "OpenCode working" : "OpenCode ready"}
            </span>
            {agentMode === "yolo" && (
              <span className="inline-flex items-center gap-0.5 rounded-sm bg-warning/15 px-1 font-medium text-warning-fg">
                <BoltBarIcon className="size-3" />
                Auto-accept
              </span>
            )}
          </Item>

          {sessionInfo && (
            <>
              <Divider />
              <Item tip="Host running the daemon" className="hidden font-mono lg:flex">
                {sessionInfo.workspace.hostname}
              </Item>
            </>
          )}
        </div>
      </footer>
    </TooltipProvider>
  );
}
