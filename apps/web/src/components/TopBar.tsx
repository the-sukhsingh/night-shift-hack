import { useNavigate } from "@tanstack/react-router";
import * as React from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { shortcutKeys } from "../lib/shortcuts.js";
import { useIsDesktop } from "../hooks/use-is-desktop.js";
import { useBrowcodeStore, type AppMode } from "../stores/browcode-store.js";
import { BrowcodeMark, BrowcodeWordmark } from "./BrowcodeLogo.js";
import { NotificationsMenu } from "./NotificationsMenu.js";
import { PortsMenu } from "./PortsMenu.js";
import { ThemeToggle } from "./ThemeToggle.js";
import {
  BranchIcon,
  CaretDownBarIcon,
  CheckBarIcon,
  FolderBarIcon,
  KeyboardBarIcon,
  SearchBarIcon,
  SidebarIcon,
  SidebarRightIcon,
  SignOutIcon,
  TerminalBarIcon,
} from "./icons/bar-icons.js";

type WorkspaceDir = { name: string; path: string; isGitRepo: boolean };

export function TopBar() {
  const navigate = useNavigate();
  const transport = useBrowcodeStore((s) => s.transport);
  const sessionInfo = useBrowcodeStore((s) => s.sessionInfo);
  const gitStatus = useBrowcodeStore((s) => s.gitStatus);
  const showLeftPanel = useBrowcodeStore((s) => s.showLeftPanel);
  const showTerminal = useBrowcodeStore((s) => s.showTerminal);
  const showChat = useBrowcodeStore((s) => s.showChat);
  const toggleLeftPanel = useBrowcodeStore((s) => s.toggleLeftPanel);
  const toggleTerminal = useBrowcodeStore((s) => s.toggleTerminal);
  const toggleChat = useBrowcodeStore((s) => s.toggleChat);
  const setQuickOpenVisible = useBrowcodeStore((s) => s.setQuickOpenVisible);
  const appMode = useBrowcodeStore((s) => s.appMode);
  const setAppMode = useBrowcodeStore((s) => s.setAppMode);
  const ide = appMode === "ide";
  const setShortcutsOpen = useBrowcodeStore((s) => s.setShortcutsOpen);
  const desktop = useIsDesktop();
  const sidebarOpen = useBrowcodeStore((s) => s.agentSidebarOpen);
  const setSidebarOpen = useBrowcodeStore((s) => s.setAgentSidebarOpen);
  const drawerOpen = useBrowcodeStore((s) => s.chatsDrawerOpen);
  const setDrawerOpen = useBrowcodeStore((s) => s.setChatsDrawerOpen);
  const chatsShown = desktop ? sidebarOpen : drawerOpen;
  const agentPanel = useBrowcodeStore((s) => s.agentPanel);
  const setAgentPanel = useBrowcodeStore((s) => s.setAgentPanel);
  const disconnect = useBrowcodeStore((s) => s.disconnect);

  const [dirs, setDirs] = React.useState<WorkspaceDir[]>([]);
  const canSwitch = Boolean(sessionInfo?.workspace.allowWorkspaceSwitch);
  const workspaceName = sessionInfo?.workspace.name ?? "Connecting…";
  const rootPath = sessionInfo?.workspace.rootPath;

  const loadWorkspaces = async (open: boolean) => {
    if (!open || !transport) return;
    const res = await transport.rpc.call("session.workspaces.list", {});
    setDirs(res.entries);
  };

  const switchWorkspace = async (targetPath: string) => {
    if (!transport) return;
    await transport.rpc.call("session.workspaces.switch", { path: targetPath });
  };

  return (
    <TooltipProvider>
      <header className="relative flex h-11 shrink-0 select-none items-center gap-3 border-b border-border bg-surface px-3">
        {/* Left: brand, workspace, branch */}
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex items-center gap-2 pr-1">
            <BrowcodeMark size={24} />
            <BrowcodeWordmark className="hidden text-lg text-foreground sm:inline" />
          </div>

          {!ide && (
            <PanelToggle
              label="Chats"
              shortcut={shortcutKeys("toggle-chats", "agent")}
              pressed={chatsShown}
              onClick={() => (desktop ? setSidebarOpen(!sidebarOpen) : setDrawerOpen(!drawerOpen))}
            >
              <SidebarIcon className="size-4" />
            </PanelToggle>
          )}

          <span className="h-4 w-px shrink-0 bg-border-strong" aria-hidden="true" />

          {canSwitch ? (
            <DropdownMenu onOpenChange={(open) => void loadWorkspaces(open)}>
              <DropdownMenuTrigger
                render={
                  <Button variant="ghost" size="sm" className="h-8 max-w-52 gap-1.5 px-2 text-sm" title={rootPath} />
                }
              >
                <FolderBarIcon className="size-4 shrink-0 text-muted-foreground" />
                <span className="truncate font-medium">{workspaceName}</span>
                <CaretDownBarIcon className="size-3.5 shrink-0 text-muted-foreground" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-72">
                <DropdownMenuGroup>
                  <DropdownMenuLabel>Switch workspace</DropdownMenuLabel>
                  {dirs.length === 0 && (
                    <div className="px-2 py-1.5 text-sm text-muted-foreground">No other workspaces found</div>
                  )}
                  {dirs.map((d) => (
                    <DropdownMenuItem key={d.path} onClick={() => void switchWorkspace(d.path)}>
                      <span className="min-w-0 flex-1 truncate">{d.name}</span>
                      {d.path === rootPath && <CheckBarIcon className="size-3.5 text-primary" />}
                      {d.isGitRepo && (
                        <span className="rounded-sm bg-muted px-1.5 text-xs text-muted-foreground">git</span>
                      )}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <div className="flex h-8 max-w-52 items-center gap-1.5 px-2 text-sm" title={rootPath}>
              <FolderBarIcon className="size-4 shrink-0 text-muted-foreground" />
              <span className="truncate font-medium">{workspaceName}</span>
            </div>
          )}

          {gitStatus?.isRepo && gitStatus.branch && (
            <div className="hidden h-6.5 items-center gap-1.5 rounded-md bg-control px-2 text-xs text-muted-foreground shadow-xs ring-1 ring-line md:flex">
              <BranchIcon className="size-3.5" />
              <span className="max-w-32 truncate font-mono">{gitStatus.branch}</span>
            </div>
          )}
        </div>

        {/* Center: command palette */}
        <div className="flex min-w-0 flex-1 justify-center">
          {ide && (
          <button
            type="button"
            onClick={() => setQuickOpenVisible(true)}
            className="btn-tactile flex h-8 w-full max-w-md items-center gap-2 rounded-lg bg-control px-2.5 text-sm text-muted-foreground shadow-xs ring-1 ring-line outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary"
            aria-label="Search files"
          >
            <SearchBarIcon className="size-4 shrink-0" />
            <span className="min-w-0 flex-1 truncate text-left">Search files</span>
            <span className="hidden items-center gap-1 sm:flex">
              <Kbd>Ctrl</Kbd>
              <Kbd>P</Kbd>
            </span>
          </button>
          )}
        </div>

        {/* Right: panel toggles, theme, disconnect */}
        <div className="flex shrink-0 items-center gap-2">
          <AppModeSwitch mode={appMode} onChange={setAppMode} />
          {!ide && (
            <PanelToggle
              label="Side panel"
              shortcut={shortcutKeys("toggle-side-panel", "agent")}
              pressed={agentPanel.open}
              onClick={() => setAgentPanel({ open: !agentPanel.open })}
            >
              <SidebarRightIcon className="size-4" />
            </PanelToggle>
          )}
          {ide && (
            <>
          <div className="flex items-center" role="group" aria-label="Panels">
            <PanelToggle label="Sidebar" shortcut={shortcutKeys("toggle-sidebar", "ide")} pressed={showLeftPanel} onClick={toggleLeftPanel}>
              <SidebarIcon className="size-4" />
            </PanelToggle>
            <PanelToggle label="Terminal" shortcut={shortcutKeys("toggle-terminal", "ide")} pressed={showTerminal} onClick={toggleTerminal}>
              <TerminalBarIcon className="size-4" />
            </PanelToggle>
            <PanelToggle label="Agent chat" shortcut={shortcutKeys("toggle-agent-chat", "ide")} pressed={showChat} onClick={toggleChat}>
              <SidebarRightIcon className="size-4" />
            </PanelToggle>
          </div>
            </>
          )}

          <span className="h-4 w-px shrink-0 bg-border-strong" aria-hidden="true" />

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => void navigate({ to: "/nightshift" })}
              className="btn-tactile mr-1 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-400 hover:bg-emerald-500/25 focus-visible:ring-2 focus-visible:ring-primary"
            >
              NightShift
            </button>
            <PortsMenu />
            <NotificationsMenu />
            <ThemeToggle />
            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    aria-label="Keyboard shortcuts"
                    onClick={() => setShortcutsOpen(true)}
                    className="btn-tactile grid size-7 place-items-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary"
                  />
                }
              >
                <KeyboardBarIcon className="size-4" />
              </TooltipTrigger>
              <TooltipContent>
                Keyboard shortcuts
                <KbdGroup className="ml-2">
                  {(shortcutKeys("shortcuts", appMode) ?? []).map((k, i) => (
                    <Kbd key={`${k}${i}`}>{k}</Kbd>
                  ))}
                </KbdGroup>
              </TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    aria-label="Disconnect"
                    onClick={() => {
                      disconnect();
                      void navigate({ to: "/" });
                    }}
                    className="btn-tactile grid size-7 place-items-center rounded-md text-muted-foreground outline-none hover:text-destructive focus-visible:ring-2 focus-visible:ring-primary"
                  />
                }
              >
                <SignOutIcon className="size-4" />
              </TooltipTrigger>
              <TooltipContent>Disconnect</TooltipContent>
            </Tooltip>
          </div>
        </div>
      </header>
    </TooltipProvider>
  );
}

function PanelToggle({
  label,
  pressed,
  onClick,
  shortcut,
  children,
}: {
  label: string;
  shortcut?: string[];
  pressed: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label={`${pressed ? "Hide" : "Show"} ${label.toLowerCase()}`}
            aria-pressed={pressed}
            onClick={onClick}
            className={cn(
              "btn-tactile grid h-7 w-6.5 place-items-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-primary",
              pressed ? "text-foreground" : "text-faint hover:text-foreground",
            )}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>
        {pressed ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
        {shortcut && (
          <KbdGroup className="ml-2">
            {shortcut.map((k, i) => (
              <Kbd key={`${k}${i}`}>{k}</Kbd>
            ))}
          </KbdGroup>
        )}
      </TooltipContent>
    </Tooltip>
  );
}

function AppModeSwitch({ mode, onChange }: { mode: AppMode; onChange: (mode: AppMode) => void }) {
  const options: Array<{ id: AppMode; label: string }> = [
    { id: "agent", label: "Agent" },
    { id: "ide", label: "IDE" },
  ];
  return (
    <div className="flex items-center gap-0.5 rounded-lg bg-muted p-0.5" role="group" aria-label="Workspace mode">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={mode === o.id}
          onClick={() => onChange(o.id)}
          className={cn(
            "btn-tactile h-6 rounded-md px-2.5 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-primary",
            mode === o.id ? "bg-control text-foreground shadow-xs ring-1 ring-line" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
