import { randomUUID } from "node:crypto";
import os from "node:os";
import type { PtyInfo } from "@nightshift/protocol";
import * as pty from "node-pty";
import { DaemonServiceError, type WorkspacePathJail } from "./fs-service.js";

interface ManagedPty {
  info: PtyInfo;
  proc: pty.IPty;
}

export interface PtyManagerCallbacks {
  onData: (ptyId: string, data: string) => void;
  onExit: (ptyId: string, exitCode: number, signal?: number) => void;
}

/** Manages interactive PTY shell sessions scoped to the active workspace. */
export class PtyManager {
  private readonly sessions = new Map<string, ManagedPty>();
  private counter = 0;

  constructor(
    private readonly jail: WorkspacePathJail,
    private readonly callbacks: PtyManagerCallbacks,
  ) {}

  async spawn(params: {
    cols?: number;
    rows?: number;
    cwd?: string;
    shell?: string;
    title?: string;
  }): Promise<PtyInfo> {
    const ptyId = `pty_${++this.counter}_${randomUUID().slice(0, 6)}`;
    const cols = params.cols ?? 80;
    const rows = params.rows ?? 24;
    const cwd = params.cwd
      ? await this.jail.resolveExisting(params.cwd)
      : this.jail.root;
    const shell = params.shell?.trim() || defaultShell();
    const title = params.title?.trim() || `${pathBase(shell)} #${this.counter}`;

    const proc = pty.spawn(shell, [], {
      name: "xterm-256color",
      cols,
      rows,
      cwd,
      env: process.env as Record<string, string>,
    });

    const info: PtyInfo = {
      ptyId,
      title,
      shell,
      cwd: this.jail.toRelativePosix(cwd) || ".",
      cols,
      rows,
      createdAt: Date.now(),
    };

    proc.onData((data) => {
      this.callbacks.onData(ptyId, data);
    });

    proc.onExit(({ exitCode, signal }) => {
      this.sessions.delete(ptyId);
      this.callbacks.onExit(ptyId, exitCode, signal);
    });

    this.sessions.set(ptyId, { info, proc });
    return info;
  }

  /**
   * Runs a program the daemon chose, such as an agent's sign-in command, in a terminal the web page
   * can show. The program and its arguments come from the daemon, never from the page.
   */
  spawnProcess(params: {
    command: string;
    args: string[];
    env?: Record<string, string>;
    title: string;
    cols?: number;
    rows?: number;
    onExit?: (exitCode: number) => void;
  }): PtyInfo {
    const ptyId = `pty_${++this.counter}_${randomUUID().slice(0, 6)}`;
    const cols = params.cols ?? 100;
    const rows = params.rows ?? 28;
    // Windows cannot start .cmd shims directly; go through cmd.exe.
    const viaShell = os.platform() === "win32" && /\.(cmd|bat)$/i.test(params.command);
    const file = viaShell ? process.env.COMSPEC || "cmd.exe" : params.command;
    const args: string[] | string = viaShell
      ? `/d /s /c "${[`"${params.command}"`, ...params.args].join(" ")}"`
      : params.args;

    const proc = pty.spawn(file, args, {
      name: "xterm-256color",
      cols,
      rows,
      cwd: this.jail.root,
      env: { ...process.env, ...params.env } as Record<string, string>,
    });
    const info: PtyInfo = {
      ptyId,
      title: params.title,
      shell: params.command,
      cwd: ".",
      cols,
      rows,
      createdAt: Date.now(),
    };
    proc.onData((data) => this.callbacks.onData(ptyId, data));
    proc.onExit(({ exitCode, signal }) => {
      this.sessions.delete(ptyId);
      this.callbacks.onExit(ptyId, exitCode, signal);
      params.onExit?.(exitCode);
    });
    this.sessions.set(ptyId, { info, proc });
    return info;
  }

  resize(ptyId: string, cols: number, rows: number): void {
    const entry = this.requireSession(ptyId);
    entry.proc.resize(cols, rows);
    entry.info = { ...entry.info, cols, rows };
  }

  write(ptyId: string, data: string): void {
    const entry = this.requireSession(ptyId);
    entry.proc.write(data);
  }

  kill(ptyId: string): void {
    const entry = this.sessions.get(ptyId);
    if (!entry) return;
    this.sessions.delete(ptyId);
    entry.proc.kill();
  }

  list(): PtyInfo[] {
    return Array.from(this.sessions.values()).map((s) => s.info);
  }

  killAll(): void {
    for (const entry of this.sessions.values()) {
      try {
        entry.proc.kill();
      } catch {
        // Ignore already-exited PTYs
      }
    }
    this.sessions.clear();
  }

  private requireSession(ptyId: string): ManagedPty {
    const entry = this.sessions.get(ptyId);
    if (!entry) {
      throw new DaemonServiceError("ENOENT", `PTY session not found: ${ptyId}`);
    }
    return entry;
  }
}

function defaultShell(): string {
  if (os.platform() === "win32") {
    return process.env.COMSPEC || "powershell.exe";
  }
  return process.env.SHELL || "/bin/bash";
}

function pathBase(shellPath: string): string {
  const normalized = shellPath.replace(/\\/g, "/");
  const idx = normalized.lastIndexOf("/");
  return idx >= 0 ? normalized.slice(idx + 1) : normalized;
}
