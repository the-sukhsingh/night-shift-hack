import { spawn, type ChildProcess } from "node:child_process";
import type { TunnelInfo, TunnelProtocol } from "@nightshift/protocol";
import { DaemonServiceError } from "./fs-service.js";

const TRYCLOUDFLARE_URL_RE = /https:\/\/[a-zA-Z0-9-]+\.trycloudflare\.com/;
const START_TIMEOUT_MS = 20_000;

interface TunnelEntry {
  info: TunnelInfo;
  child: ChildProcess | null;
  stopping: boolean;
}

/**
 * Manages ephemeral Cloudflare Quick Tunnels (`cloudflared tunnel --url ...`)
 * so remote browser clients can reach localhost services on the daemon machine.
 */
export class TunnelManager {
  private readonly tunnels = new Map<number, TunnelEntry>();
  private availableCache = false;

  constructor(private readonly onUpdate?: (info: TunnelInfo) => void) {}

  async isAvailable(): Promise<boolean> {
    if (this.availableCache) return true;
    const ok = await new Promise<boolean>((resolve) => {
      const child = spawn("cloudflared", ["--version"], {
        stdio: "ignore",
        windowsHide: true,
      });
      child.once("error", () => resolve(false));
      child.once("exit", (code) => resolve(code === 0));
    });
    if (ok) this.availableCache = true;
    return ok;
  }

  async list(): Promise<{ available: boolean; tunnels: TunnelInfo[] }> {
    const available = await this.isAvailable();
    const tunnels = Array.from(this.tunnels.values())
      .map((entry) => entry.info)
      .sort((a, b) => a.port - b.port);
    return { available, tunnels };
  }

  async start(port: number, protocol: TunnelProtocol = "http"): Promise<TunnelInfo> {
    const existing = this.tunnels.get(port);
    if (existing && (existing.info.status === "active" || existing.info.status === "starting")) {
      return existing.info;
    }
    if (existing) {
      this.stop(port);
    }

    const available = await this.isAvailable();
    if (!available) {
      throw new DaemonServiceError(
        "CLOUDFLARED_NOT_FOUND",
        "cloudflared is not installed on the daemon machine.",
      );
    }

    const targetUrl = `${protocol}://127.0.0.1:${port}`;
    const child = spawn(
      "cloudflared",
      ["tunnel", "--no-autoupdate", "--url", targetUrl],
      {
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      },
    );

    const entry: TunnelEntry = {
      info: {
        port,
        protocol,
        url: null,
        status: "starting",
        createdAt: Date.now(),
      },
      child,
      stopping: false,
    };
    this.tunnels.set(port, entry);
    this.onUpdate?.(entry.info);

    return new Promise<TunnelInfo>((resolve, reject) => {
      let settled = false;
      let lastLogLine = "";

      const timeout = setTimeout(() => {
        if (settled) return;
        settled = true;
        entry.stopping = true;
        child.kill();
        this.tunnels.delete(port);
        this.onUpdate?.({ ...entry.info, status: "stopped" });
        reject(
          new DaemonServiceError(
            "TUNNEL_TIMEOUT",
            `Timed out waiting for cloudflared URL on port ${port}.`,
          ),
        );
      }, START_TIMEOUT_MS);

      const handleChunk = (chunk: Buffer) => {
        const text = chunk.toString("utf8");
        const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        const tail = lines[lines.length - 1];
        if (tail) lastLogLine = tail;

        if (settled) return;
        const match = TRYCLOUDFLARE_URL_RE.exec(text);
        if (match) {
          settled = true;
          clearTimeout(timeout);
          entry.info = {
            ...entry.info,
            status: "active",
            url: match[0],
          };
          this.onUpdate?.(entry.info);
          resolve(entry.info);
        }
      };

      child.stdout?.on("data", handleChunk);
      child.stderr?.on("data", handleChunk);

      child.once("error", (err) => {
        clearTimeout(timeout);
        this.tunnels.delete(port);
        if (!settled) {
          settled = true;
          this.onUpdate?.({ ...entry.info, status: "stopped" });
          reject(new DaemonServiceError("TUNNEL_FAILED", err.message));
          return;
        }
        if (!entry.stopping) {
          this.onUpdate?.({
            ...entry.info,
            status: "error",
            error: err.message,
          });
        }
      });

      child.once("exit", (code) => {
        clearTimeout(timeout);
        this.tunnels.delete(port);
        if (!settled) {
          settled = true;
          this.onUpdate?.({ ...entry.info, status: "stopped" });
          reject(
            new DaemonServiceError(
              "TUNNEL_FAILED",
              lastLogLine || `cloudflared exited with code ${code ?? "unknown"}.`,
            ),
          );
          return;
        }
        if (!entry.stopping) {
          this.onUpdate?.({
            ...entry.info,
            status: code === 0 ? "stopped" : "error",
            error: code === 0 ? undefined : `Tunnel exited with code ${code ?? "unknown"}.`,
          });
        }
      });
    });
  }

  stop(port: number): void {
    const entry = this.tunnels.get(port);
    if (!entry) return;
    entry.stopping = true;
    this.tunnels.delete(port);
    try {
      entry.child?.kill();
    } catch {
      // Ignore already-exited child errors
    }
    this.onUpdate?.({ ...entry.info, status: "stopped" });
  }

  stopAll(): void {
    for (const port of Array.from(this.tunnels.keys())) {
      this.stop(port);
    }
  }
}
