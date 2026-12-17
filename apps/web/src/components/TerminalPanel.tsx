import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import type { ITheme } from "@xterm/xterm";
import { useEffect, useRef } from "react";
import { getTheme, useTheme, type Theme } from "../lib/theme.js";
import { subscribePtyData, useBrowcodeStore } from "../stores/browcode-store.js";
import { CloseIcon, PlusIcon, TerminalIcon } from "./icons/index.js";

const TERMINAL_THEMES: Record<Theme, ITheme> = {
  dark: {
    background: "#191919",
    foreground: "#f5f5f5",
    cursor: "#2b7fff",
    selectionBackground: "rgba(43, 127, 255, 0.3)",
  },
  light: {
    background: "#fbfbfb",
    foreground: "#181818",
    cursor: "#056dff",
    cursorAccent: "#fbfbfb",
    selectionBackground: "rgba(5, 109, 255, 0.2)",
    black: "#24292f",
    red: "#cf222e",
    green: "#116329",
    yellow: "#7d4e00",
    blue: "#0969da",
    magenta: "#8250df",
    cyan: "#1b7c83",
    white: "#6e7781",
    brightBlack: "#57606a",
    brightRed: "#a40e26",
    brightGreen: "#1a7f37",
    brightYellow: "#633c01",
    brightBlue: "#218bff",
    brightMagenta: "#a475f9",
    brightCyan: "#3192aa",
    brightWhite: "#8c959f",
  },
};

export function XtermInstance({
  ptyId,
  active,
  backlog,
}: {
  ptyId: string;
  active: boolean;
  /** Output the terminal missed before it mounted. */
  backlog?: string;
}) {
  const transport = useBrowcodeStore((s) => s.transport);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const theme = useTheme();

  useEffect(() => {
    const el = containerRef.current;
    if (!el || !transport) return;

    const term = new Terminal({
      cursorBlink: true,
      fontSize: 12.5,
      fontFamily:
        '"JetBrains Mono", "Fira Code", ui-monospace, SFMono-Regular, Menlo, monospace',
      theme: TERMINAL_THEMES[getTheme()],
    });
    termRef.current = term;
    const fitAddon = new FitAddon();
    fitAddonRef.current = fitAddon;
    term.loadAddon(fitAddon);
    term.open(el);

    const syncSize = () => {
      try {
        fitAddon.fit();
        if (term.cols > 0 && term.rows > 0) {
          void transport.rpc
            .call("pty.resize", { ptyId, cols: term.cols, rows: term.rows })
            .catch(() => {});
        }
      } catch {
        // Ignore hidden resize timing issues
      }
    };

    const dataDisp = term.onData((data) => {
      void transport.rpc.call("pty.write", { ptyId, data }).catch(() => {});
    });

    if (backlog) term.write(backlog);
    const unsubPty = subscribePtyData(ptyId, (data) => {
      term.write(data);
    });

    const observer = new ResizeObserver(() => syncSize());
    observer.observe(el);
    requestAnimationFrame(syncSize);

    return () => {
      observer.disconnect();
      unsubPty();
      dataDisp.dispose();
      term.dispose();
      termRef.current = null;
    };
  }, [ptyId, transport]);

  useEffect(() => {
    if (termRef.current) termRef.current.options.theme = TERMINAL_THEMES[theme];
  }, [theme]);

  useEffect(() => {
    if (active) {
      requestAnimationFrame(() => {
        try {
          fitAddonRef.current?.fit();
        } catch {
          // ignore
        }
      });
    }
  }, [active]);

  return (
    <div
      ref={containerRef}
      className={`h-full w-full px-2.5 py-1.5 ${active ? "block" : "hidden"}`}
    />
  );
}

/** `onHide` replaces the default close button action when the terminal lives in another panel. */
export function TerminalPanel({ onHide }: { onHide?: () => void } = {}) {
  const ptys = useBrowcodeStore((s) => s.ptys);
  const activePtyId = useBrowcodeStore((s) => s.activePtyId);
  const spawnPty = useBrowcodeStore((s) => s.spawnPty);
  const closePty = useBrowcodeStore((s) => s.closePty);
  const setActivePty = useBrowcodeStore((s) => s.setActivePty);
  const toggleTerminal = useBrowcodeStore((s) => s.toggleTerminal);

  const spawnedInitialRef = useRef(false);
  useEffect(() => {
    if (!spawnedInitialRef.current && ptys.length === 0) {
      spawnedInitialRef.current = true;
      void spawnPty();
    }
  }, [ptys.length, spawnPty]);

  return (
    <div className="flex h-full flex-col border-t border-border bg-background">
      <div className="flex h-8 shrink-0 select-none items-center justify-between border-b border-border bg-surface px-2">
        <div className="tabs-scrollbar flex min-w-0 flex-1 items-center gap-1 overflow-x-auto overflow-y-hidden">
          {ptys.map((p) => {
            const active = p.ptyId === activePtyId;
            return (
              <div
                key={p.ptyId}
                onClick={() => setActivePty(p.ptyId)}
                className={`group flex shrink-0 cursor-pointer select-none items-center gap-1.5 rounded px-2 py-0.5 text-xs ${
                  active
                    ? "bg-surface-hover text-foreground"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                }`}
              >
                <TerminalIcon
                  className={`h-3 w-3 ${active ? "text-foreground" : "text-faint"}`}
                  accentColor={active ? "#2b7fff" : undefined}
                />
                <span>{p.title}</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void closePty(p.ptyId);
                  }}
                  className="btn-tactile rounded p-0.5 text-faint hover:bg-border-strong hover:text-foreground"
                >
                  <CloseIcon className="h-2.5 w-2.5" />
                </button>
              </div>
            );
          })}
          <button
            type="button"
            title="New Terminal"
            onClick={() => void spawnPty()}
            className="btn-tactile shrink-0 rounded p-1 text-faint hover:bg-surface-hover hover:text-foreground"
          >
            <PlusIcon className="h-3.5 w-3.5" />
          </button>
        </div>

        <button
          type="button"
          title="Hide Terminal"
          onClick={onHide ?? toggleTerminal}
          className="btn-tactile ml-2 shrink-0 rounded p-1 text-faint hover:bg-surface-hover hover:text-foreground"
        >
          <CloseIcon className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="relative flex-1 overflow-hidden">
        {ptys.length === 0 ? (
          <div className="flex h-full select-none items-center justify-center text-xs text-faint">
            <button
              type="button"
              onClick={() => void spawnPty()}
              className="btn-tactile rounded-lg bg-card px-3 py-1.5 text-foreground ring-1 ring-line shadow-xs hover:bg-muted"
            >
              New Terminal
            </button>
          </div>
        ) : (
          ptys.map((p) => (
            <XtermInstance key={p.ptyId} ptyId={p.ptyId} active={p.ptyId === activePtyId} />
          ))
        )}
      </div>
    </div>
  );
}
