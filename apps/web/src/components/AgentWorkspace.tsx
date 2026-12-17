import * as React from "react";
import { cn } from "@/lib/utils";
import { useBrowcodeStore } from "../stores/browcode-store.js";
import { useIsDesktop } from "../hooks/use-is-desktop.js";
import { AgentChatPanel } from "./AgentChatPanel.js";
import { AgentSidePanel } from "./agent/agent-side-panel.js";
import { SessionSidebar } from "./agent/session-sidebar.js";

const PANEL_MIN = 320;
const PANEL_MAX = 720;
const EASE = "var(--ease-out-snappy)";

/**
 * Agent mode: the conversation, with a fixed chat list on the left (a drawer on narrow
 * screens) and a collapsible panel on the right for changes, source control and terminal.
 */
export function AgentWorkspace() {
  const drawerOpen = useBrowcodeStore((s) => s.chatsDrawerOpen);
  const setDrawerOpen = useBrowcodeStore((s) => s.setChatsDrawerOpen);
  const sidebarOpen = useBrowcodeStore((s) => s.agentSidebarOpen);
  const panelOpen = useBrowcodeStore((s) => s.agentPanel.open);
  const setAgentPanel = useBrowcodeStore((s) => s.setAgentPanel);
  const closeDiffTab = useBrowcodeStore((s) => s.closeDiffTab);
  const desktop = useIsDesktop();

  const [panelWidth, setPanelWidth] = React.useState(440);
  const [dragging, setDragging] = React.useState(false);

  // Keep the panel's contents mounted while it slides closed, then drop them (this ends the
  // terminal's size observer instead of letting it fit a zero-width box).
  const [mounted, setMounted] = React.useState(panelOpen);
  React.useEffect(() => {
    if (panelOpen) {
      setMounted(true);
      return;
    }
    const id = window.setTimeout(() => setMounted(false), 260);
    return () => window.clearTimeout(id);
  }, [panelOpen]);

  // A diff opened here must not linger as an editor tab when the user switches to IDE mode.
  React.useEffect(() => () => closeDiffTab(), [closeDiffTab]);

  React.useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawerOpen, setDrawerOpen]);

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    setDragging(true);
    const startX = e.clientX;
    const initial = panelWidth;
    const onMove = (ev: MouseEvent) =>
      setPanelWidth(Math.min(PANEL_MAX, Math.max(PANEL_MIN, initial - (ev.clientX - startX))));
    const onUp = () => {
      setDragging(false);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  return (
    <div className={cn("relative flex min-h-0 flex-1", dragging && "select-none")} data-file-links="off">
      {dragging && <div className="fixed inset-0 z-50 cursor-col-resize" />}

      {/* Wide screens: a column that can be collapsed. */}
      <aside
        className="hidden shrink-0 overflow-hidden lg:block"
        style={{
          width: sidebarOpen ? 256 : 0,
          transition: `width 240ms ${EASE}`,
        }}
        aria-hidden={!sidebarOpen}
        inert={!sidebarOpen}
      >
        {/* Fixed width inside, so the list does not reflow while the column collapses. */}
        <div className="h-full w-64 border-r border-border">
          <SessionSidebar />
        </div>
      </aside>

      {/* Narrow screens: a drawer over the chat. */}
      <div
        className={cn("fixed inset-0 z-40 lg:hidden", drawerOpen ? "pointer-events-auto" : "pointer-events-none")}
        aria-hidden={!drawerOpen}
      >
        <div
          className={cn("absolute inset-0 bg-black/40", drawerOpen ? "opacity-100" : "opacity-0")}
          style={{ transition: `opacity 200ms ${EASE}` }}
          onClick={() => setDrawerOpen(false)}
        />
        <aside
          className="absolute inset-y-0 left-0 w-72 max-w-[85%] border-r border-border shadow-xl"
          style={{
            transform: drawerOpen ? "translateX(0)" : "translateX(-100%)",
            transition: `transform 240ms ${EASE}`,
          }}
        >
          <SessionSidebar onNavigate={() => setDrawerOpen(false)} />
        </aside>
      </div>

      <main className="min-w-0 flex-1">
        <AgentChatPanel layout="full" />
      </main>

      {/* Right panel. Wide: slides the chat over. Narrow: an overlay from the right. */}
      {desktop ? (
        <div
          className="relative shrink-0 overflow-hidden border-l border-border"
          style={{
            width: panelOpen ? panelWidth : 0,
            borderLeftWidth: panelOpen ? 1 : 0,
            transition: dragging ? "none" : `width 240ms ${EASE}`,
          }}
          aria-hidden={!panelOpen}
          inert={!panelOpen}
        >
          {/* The content keeps its width while the frame collapses, so nothing reflows. */}
          <div className="h-full" style={{ width: panelWidth }}>
            {panelOpen && (
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize side panel"
                onMouseDown={startResize}
                className="absolute inset-y-0 left-0 z-10 w-1 cursor-col-resize hover:bg-primary/40"
              />
            )}
            {mounted && <AgentSidePanel />}
          </div>
        </div>
      ) : (
        <div
          className={cn("fixed inset-0 z-40", panelOpen ? "pointer-events-auto" : "pointer-events-none")}
          aria-hidden={!panelOpen}
        >
          <div
            className={cn("absolute inset-0 bg-black/40", panelOpen ? "opacity-100" : "opacity-0")}
            style={{ transition: `opacity 200ms ${EASE}` }}
            onClick={() => setAgentPanel({ open: false })}
          />
          <aside
            className="absolute inset-y-0 right-0 w-[26rem] max-w-full border-l border-border shadow-xl"
            style={{
              transform: panelOpen ? "translateX(0)" : "translateX(100%)",
              transition: `transform 240ms ${EASE}`,
            }}
          >
            {mounted && <AgentSidePanel />}
          </aside>
        </div>
      )}
    </div>
  );
}
