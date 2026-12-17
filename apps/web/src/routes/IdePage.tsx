import { useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { AgentChatPanel } from "../components/AgentChatPanel.js";
import { EditorArea } from "../components/EditorArea.js";
import { FileExplorer } from "../components/FileExplorer.js";
import { GitPanel } from "../components/GitPanel.js";
import {
  ChatIcon,
  CodeIcon,
  SpinnerIcon,
  TerminalIcon,
} from "../components/icons/index.js";
import { QuickOpenModal } from "../components/QuickOpenModal.js";
import { SearchPanel } from "../components/SearchPanel.js";
import { Files01Icon, GitBranchIcon, Search01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { ChatBarIcon, CodeBarIcon, FilesBarIcon, TerminalBarIcon } from "../components/icons/bar-icons.js";
import { AgentWorkspace } from "../components/AgentWorkspace.js";
import { ManageAgentsDialog } from "../components/ManageAgentsDialog.js";
import { NightShiftWorkspace } from "../components/NightShiftWorkspace.js";
import { ShortcutsDialog } from "../components/ShortcutsDialog.js";
import { useAppShortcuts } from "../hooks/use-app-shortcuts.js";
import { StatusBar } from "../components/StatusBar.js";
import { TerminalPanel } from "../components/TerminalPanel.js";
import { TopBar } from "../components/TopBar.js";
import { useBrowcodeStore } from "../stores/browcode-store.js";

type MobilePane = "editor" | "files" | "terminal" | "chat";

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function IdePage() {
  const navigate = useNavigate();
  const connectionState = useBrowcodeStore((s) => s.connectionState);
  const leftPanel = useBrowcodeStore((s) => s.leftPanel);
  const showLeftPanel = useBrowcodeStore((s) => s.showLeftPanel);
  const showTerminal = useBrowcodeStore((s) => s.showTerminal);
  const showChat = useBrowcodeStore((s) => s.showChat);
  const gitCount = useBrowcodeStore((s) => s.gitStatus?.files.length ?? 0);
  const appMode = useBrowcodeStore((s) => s.appMode);

  const setLeftPanel = useBrowcodeStore((s) => s.setLeftPanel);
  const restoreSession = useBrowcodeStore((s) => s.restoreSession);

  const [restoring, setRestoring] = useState(connectionState.status !== "connected");
  const [mobilePane, setMobilePane] = useState<MobilePane>("editor");

  const [leftWidth, setLeftWidth] = useState(252);
  const [rightWidth, setRightWidth] = useState(372);
  const [terminalHeight, setTerminalHeight] = useState(220);
  const [dragging, setDragging] = useState<"left" | "right" | "bottom" | null>(null);

  useEffect(() => {
    if (connectionState.status === "connected") {
      setRestoring(false);
      return;
    }
    let cancelled = false;
    void (async () => {
      const ok = await restoreSession();
      if (!cancelled) {
        setRestoring(false);
        if (!ok) {
          void navigate({ to: "/pair", replace: true });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [connectionState.status, navigate, restoreSession]);

  useAppShortcuts();

  const startResize = (
    kind: "left" | "right" | "bottom",
    e: React.MouseEvent,
  ) => {
    e.preventDefault();
    setDragging(kind);
    const startX = e.clientX;
    const startY = e.clientY;
    const initialLeft = leftWidth;
    const initialRight = rightWidth;
    const initialBottom = terminalHeight;

    const onMove = (moveEv: MouseEvent) => {
      if (kind === "left") {
        setLeftWidth(clamp(initialLeft + (moveEv.clientX - startX), 180, 440));
      } else if (kind === "right") {
        setRightWidth(clamp(initialRight - (moveEv.clientX - startX), 260, 560));
      } else {
        setTerminalHeight(clamp(initialBottom - (moveEv.clientY - startY), 120, 460));
      }
    };

    const onUp = () => {
      setDragging(null);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  if (restoring) {
    return (
      <div className="flex h-full select-none items-center justify-center bg-background text-xs text-muted-foreground">
        <SpinnerIcon className="mr-2 h-4 w-4 text-muted-foreground" accentColor="#e8834a" />
        Restoring encrypted session...
      </div>
    );
  }

  if (appMode === "agent" || appMode === "nightshift") {
    return (
      <div className="flex h-full flex-col bg-background">
        <TopBar />
        <ShortcutsDialog />
        <ManageAgentsDialog />
        {appMode === "nightshift" ? <NightShiftWorkspace /> : <AgentWorkspace />}
        <StatusBar />
      </div>
    );
  }

  return (
    <div
      className={`flex h-full flex-col bg-background ${
        dragging ? "select-none" : ""
      }`}
    >
      <TopBar />
      <ShortcutsDialog />
      <ManageAgentsDialog />
      <QuickOpenModal />

      {/* Desktop Workbench */}
      <div className="relative hidden min-h-0 flex-1 lg:flex">
        {dragging && (
          <div
            className={`fixed inset-0 z-50 ${
              dragging === "bottom" ? "cursor-row-resize" : "cursor-col-resize"
            }`}
          />
        )}

        {/* Activity Rail */}
        <aside className="flex w-11 shrink-0 select-none flex-col items-center gap-1 border-r border-border bg-sunken py-2">
          <button
            type="button"
            title="Explorer"
            onClick={() => setLeftPanel("files")}
            className={`btn-tactile rounded-md p-2 ${
              showLeftPanel && leftPanel === "files"
                ? "bg-surface-hover text-foreground"
                : "text-faint hover:bg-muted hover:text-foreground"
            }`}
          >
            <HugeiconsIcon icon={Files01Icon} size={18} strokeWidth={1.5} />
          </button>
          <button
            type="button"
            title="Search (Ctrl+Shift+F)"
            onClick={() => setLeftPanel("search")}
            className={`btn-tactile rounded-md p-2 ${
              showLeftPanel && leftPanel === "search"
                ? "bg-surface-hover text-foreground"
                : "text-faint hover:bg-muted hover:text-foreground"
            }`}
          >
            <HugeiconsIcon icon={Search01Icon} size={18} strokeWidth={1.5} />
          </button>
          <button
            type="button"
            title="Source Control"
            onClick={() => setLeftPanel("git")}
            className={`btn-tactile relative rounded-md p-2 ${
              showLeftPanel && leftPanel === "git"
                ? "bg-surface-hover text-foreground"
                : "text-faint hover:bg-muted hover:text-foreground"
            }`}
          >
            <HugeiconsIcon icon={GitBranchIcon} size={18} strokeWidth={1.5} />
            {gitCount > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold tabular-nums text-primary-foreground">
                {gitCount}
              </span>
            )}
          </button>
        </aside>

        {/* Left Sidebar */}
        {showLeftPanel && (
          <>
            <aside
              style={{ width: leftWidth }}
              className="shrink-0 border-r border-border"
            >
              {leftPanel === "files" && <FileExplorer />}
              {leftPanel === "search" && <SearchPanel />}
              {leftPanel === "git" && <GitPanel />}
            </aside>
            <div
              onMouseDown={(e) => startResize("left", e)}
              className="-ml-0.5 w-1 shrink-0 cursor-col-resize bg-transparent hover:bg-primary/50"
            />
          </>
        )}

        {/* Center Editor + Terminal */}
        <main className="flex min-w-0 flex-1 flex-col">
          <div className="min-h-0 flex-1">
            <EditorArea />
          </div>
          {showTerminal && (
            <>
              <div
                onMouseDown={(e) => startResize("bottom", e)}
                className="-mt-0.5 h-1 shrink-0 cursor-row-resize bg-transparent hover:bg-primary/50"
              />
              <div style={{ height: terminalHeight }} className="shrink-0">
                <TerminalPanel />
              </div>
            </>
          )}
        </main>

        {/* Right Agentic Chat */}
        {showChat && (
          <>
            <div
              onMouseDown={(e) => startResize("right", e)}
              className="-mr-0.5 w-1 shrink-0 cursor-col-resize bg-transparent hover:bg-primary/50"
            />
            <aside style={{ width: rightWidth }} className="shrink-0">
              <AgentChatPanel />
            </aside>
          </>
        )}
      </div>

      {/* Responsive Narrow / Mobile Layout */}
      <div className="flex min-h-0 flex-1 flex-col lg:hidden">
        <div className="min-h-0 flex-1">
          {mobilePane === "editor" && <EditorArea />}
          {mobilePane === "files" && <FileExplorer />}
          {mobilePane === "terminal" && <TerminalPanel />}
          {mobilePane === "chat" && <AgentChatPanel />}
        </div>
        <nav
          aria-label="Panels"
          className="grid shrink-0 select-none grid-cols-4 border-t border-border bg-surface px-2 pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))]"
        >
          {(
            [
              { id: "files", label: "Files", icon: FilesBarIcon },
              { id: "editor", label: "Editor", icon: CodeBarIcon },
              { id: "terminal", label: "Terminal", icon: TerminalBarIcon },
              { id: "chat", label: "Agent", icon: ChatBarIcon },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = mobilePane === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => setMobilePane(item.id)}
                className="btn-tactile group flex flex-col items-center gap-1 rounded-lg py-0.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <span
                  className={`grid h-7 w-14 place-items-center rounded-full ${
                    active ? "bg-primary/12 text-primary" : "text-muted-foreground group-hover:bg-muted"
                  }`}
                >
                  <Icon className="size-5" />
                </span>
                <span className={active ? "font-medium text-foreground" : "text-muted-foreground"}>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <StatusBar />
    </div>
  );
}
