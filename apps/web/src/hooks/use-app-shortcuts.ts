import * as React from "react";
import { useBrowcodeStore } from "../stores/browcode-store.js";

/** True when the keystroke is going into something that takes text. */
function isTypingTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) ||
    target.closest(".monaco-editor, .xterm") !== null
  );
}

function toggleSidePanelTab(tab: "changes" | "git" | "terminal") {
  const { agentPanel, setAgentPanel } = useBrowcodeStore.getState();
  const showing = agentPanel.open && agentPanel.tab === tab;
  setAgentPanel(showing ? { open: false } : { open: true, tab });
}

/** Moves to the previous or next chat in the order the list shows them. */
function stepChat(direction: 1 | -1) {
  const { agentSessions, activeAgentSessionId, selectAgentSession } = useBrowcodeStore.getState();
  const ordered = [...agentSessions].sort((a, b) => b.updatedAt - a.updatedAt);
  if (ordered.length === 0) return;
  const index = ordered.findIndex((s) => s.id === activeAgentSessionId);
  const next = ordered[(index + direction + ordered.length) % ordered.length];
  if (next && next.id !== activeAgentSessionId) void selectAgentSession(next.id);
}

/** App-wide keyboard shortcuts. The list shown to users lives in `lib/shortcuts.ts`. */
export function useAppShortcuts() {
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const st = useBrowcodeStore.getState();
      const mod = e.metaKey || e.ctrlKey;
      const agent = st.appMode === "agent";
      const inTerminal = (e.target as HTMLElement | null)?.closest?.(".xterm") != null;

      // These two work everywhere, including inside the terminal.
      if (mod && !e.altKey && !e.shiftKey && e.code === "Backquote") {
        e.preventDefault();
        if (agent) toggleSidePanelTab("terminal");
        else st.toggleTerminal();
        return;
      }
      // Inside the code editor Ctrl+/ comments the line, so it keeps that meaning there.
      const inEditor = (e.target as HTMLElement | null)?.closest?.(".monaco-editor") != null;
      if (mod && !e.altKey && !e.shiftKey && e.code === "Slash" && !inEditor) {
        e.preventDefault();
        st.setShortcutsOpen(!st.shortcutsOpen);
        return;
      }
      // Ctrl+B and friends belong to the shell (tmux uses Ctrl+B) while the terminal has focus.
      if (inTerminal) return;

      if (mod && !e.shiftKey && e.code === "KeyB") {
        e.preventDefault();
        if (e.altKey) {
          if (agent) st.setAgentPanel({ open: !st.agentPanel.open });
          else st.toggleChat();
        } else if (agent) {
          const desktop = window.matchMedia("(min-width: 1024px)").matches;
          if (desktop) st.setAgentSidebarOpen(!st.agentSidebarOpen);
          else st.setChatsDrawerOpen(!st.chatsDrawerOpen);
        } else {
          st.toggleLeftPanel();
        }
        return;
      }

      if (agent) {
        if (mod && e.shiftKey && !e.altKey && e.code === "KeyD") {
          e.preventDefault();
          toggleSidePanelTab("changes");
        } else if (mod && e.shiftKey && !e.altKey && e.code === "KeyG") {
          e.preventDefault();
          toggleSidePanelTab("git");
        } else if (mod && e.altKey && !e.shiftKey && e.code === "KeyN") {
          e.preventDefault();
          st.startNewChat();
        } else if (e.altKey && !mod && !e.shiftKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
          e.preventDefault();
          stepChat(e.key === "ArrowDown" ? 1 : -1);
        } else if (e.key === "/" && !mod && !e.altKey && !isTypingTarget(e.target)) {
          const composer = document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Message"]');
          if (composer) {
            e.preventDefault();
            composer.focus();
          }
        }
        return;
      }

      if (mod && !e.shiftKey && e.code === "KeyP") {
        e.preventDefault();
        st.setQuickOpenVisible(true);
      } else if (mod && e.shiftKey && e.code === "KeyF") {
        e.preventDefault();
        st.setLeftPanel("search");
      } else if (mod && !e.shiftKey && e.code === "KeyS") {
        e.preventDefault();
        if (st.activeTabPath) void st.saveTab(st.activeTabPath);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
