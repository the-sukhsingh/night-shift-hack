import { existsSync, statSync } from "node:fs";
import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";

/** Only npm-style .cmd/.bat shims need a shell on Windows; real executables must not use one. */
export function needsShell(command: string): boolean {
  return process.platform === "win32" && /\.(cmd|bat)$/i.test(command);
}

export function quoteForShell(command: string): string {
  return needsShell(command) && /\s/.test(command) ? `"${command}"` : command;
}

export function killTree(proc: ChildProcess): void {
  if (process.platform === "win32" && proc.pid) {
    try {
      spawn("taskkill", ["/pid", String(proc.pid), "/T", "/F"], { windowsHide: true });
      return;
    } catch {
      // fall through
    }
  }
  proc.kill();
}

/**
 * Resolve a command name to an executable on PATH (with PATHEXT on Windows).
 * An absolute or relative path is returned as is when the file exists.
 */
export function findOnPath(command: string): string | null {
  if (command.includes("/") || command.includes("\\")) {
    return existsSync(command) ? command : null;
  }
  const dirs = (process.env.PATH ?? "").split(path.delimiter).filter(Boolean);
  const exts =
    process.platform === "win32"
      ? (process.env.PATHEXT ?? ".EXE;.CMD;.BAT;.COM").split(";").filter(Boolean)
      : [""];
  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = path.join(dir, command + ext);
      try {
        if (statSync(candidate).isFile()) return candidate;
      } catch {
        // not here
      }
    }
  }
  return null;
}

/** Runs a short command and returns its output. Never rejects; a timeout or spawn error gives code -1. */
export function runCapture(
  command: string,
  args: string[],
  timeoutMs = 8000,
): Promise<{ code: number; stdout: string }> {
  return new Promise((resolve) => {
    let stdout = "";
    let settled = false;
    const done = (code: number) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ code, stdout });
    };
    let proc: ChildProcess;
    try {
      proc = spawn(quoteForShell(command), args, {
        shell: needsShell(command),
        windowsHide: true,
        stdio: ["ignore", "pipe", "ignore"],
      });
    } catch {
      return resolve({ code: -1, stdout: "" });
    }
    const timer = setTimeout(() => {
      killTree(proc);
      done(-1);
    }, timeoutMs);
    proc.stdout?.on("data", (d: Buffer) => {
      stdout += d.toString();
    });
    proc.once("error", () => done(-1));
    proc.once("close", (code) => done(code ?? -1));
  });
}
