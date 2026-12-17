import { Check, Copy, ExternalLink, Globe, Loader2, X } from "lucide-react";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useBrowcodeStore } from "../stores/browcode-store.js";

const COMMON_PORTS = [3000, 5173, 8080, 4000] as const;

/**
 * Popover in the workspace top bar for exposing localhost ports on the daemon
 * machine as public HTTPS URLs using Cloudflare Quick Tunnels (`cloudflared`).
 */
export function PortsMenu() {
  const tunnels = useBrowcodeStore((s) => s.tunnels);
  const cloudflaredAvailable = useBrowcodeStore((s) => s.cloudflaredAvailable);
  const refreshTunnels = useBrowcodeStore((s) => s.refreshTunnels);
  const startTunnel = useBrowcodeStore((s) => s.startTunnel);
  const stopTunnel = useBrowcodeStore((s) => s.stopTunnel);

  const [open, setOpen] = React.useState(false);
  const [portInput, setPortInput] = React.useState("");
  const [startingPort, setStartingPort] = React.useState<number | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [copiedPort, setCopiedPort] = React.useState<number | null>(null);

  const activeCount = tunnels.filter((t) => t.status === "active").length;

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (nextOpen) {
      setError(null);
      void refreshTunnels().catch(() => {});
    }
  };

  const exposePort = async (rawPort: number) => {
    if (!Number.isInteger(rawPort) || rawPort < 1 || rawPort > 65535) {
      setError("Enter a valid port between 1 and 65535.");
      return;
    }
    setError(null);
    setStartingPort(rawPort);
    try {
      await startTunnel(rawPort, "http");
      setPortInput("");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setStartingPort(null);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void exposePort(Number.parseInt(portInput.trim(), 10));
  };

  const copyUrl = async (port: number, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedPort(port);
      window.setTimeout(() => {
        setCopiedPort((cur) => (cur === port ? null : cur));
      }, 1500);
    } catch {
      // Clipboard write can fail in non-secure contexts
    }
  };

  const activePorts = new Set(tunnels.map((t) => t.port));

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <Tooltip>
        <TooltipTrigger
          render={
            <PopoverTrigger
              render={
                <button
                  type="button"
                  aria-label="Public ports"
                  className={cn(
                    "btn-tactile relative grid size-7 place-items-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-primary",
                    activeCount > 0 ? "text-primary" : "text-muted-foreground hover:text-foreground",
                  )}
                />
              }
            >
              <Globe className="size-4" />
              {activeCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 grid min-w-3.5 place-items-center rounded-full bg-primary px-1 text-[9px] font-semibold leading-3.5 text-primary-foreground">
                  {activeCount}
                </span>
              )}
            </PopoverTrigger>
          }
        />
        <TooltipContent>
          {activeCount > 0 ? `Public ports (${activeCount} active)` : "Expose localhost port"}
        </TooltipContent>
      </Tooltip>

      <PopoverContent align="end" className="w-84 gap-3 p-3.5">
        <div className="flex flex-col gap-0.5">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-foreground">Public ports</span>
            <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
              cloudflared
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            Forward a localhost port from the daemon machine to a public HTTPS URL.
          </p>
        </div>

        {cloudflaredAvailable === false ? (
          <div className="rounded-md bg-muted/70 p-2.5 text-xs text-muted-foreground">
            <p className="font-medium text-foreground">cloudflared not found on daemon</p>
            <p className="mt-1">
              Install it on the host running <code className="font-mono">browcode</code>:
            </p>
            <pre className="mt-1.5 overflow-x-auto rounded bg-background px-2 py-1.5 font-mono text-[11px] text-foreground">
              brew install cloudflared{"\n"}winget install Cloudflare.cloudflared
            </pre>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex items-center gap-1.5">
            <input
              type="number"
              min={1}
              max={65535}
              inputMode="numeric"
              placeholder="Port (e.g. 3000)"
              value={portInput}
              onChange={(e) => setPortInput(e.target.value)}
              disabled={startingPort !== null}
              className="h-8 min-w-0 flex-1 rounded-md border border-border bg-background px-2.5 font-mono text-xs text-foreground placeholder:text-faint focus:border-primary focus:outline-none"
            />
            <Button
              type="submit"
              size="sm"
              disabled={startingPort !== null || !portInput.trim()}
              className="h-8 shrink-0 px-3 text-xs"
            >
              {startingPort !== null ? (
                <>
                  <Loader2 className="size-3.5 animate-spin" />
                  Starting
                </>
              ) : (
                "Expose"
              )}
            </Button>
          </form>
        )}

        {cloudflaredAvailable !== false && (
          <div className="flex flex-wrap items-center gap-1">
            <span className="mr-0.5 text-[11px] text-faint">Quick:</span>
            {COMMON_PORTS.map((port) => {
              const busy = activePorts.has(port) || startingPort === port;
              return (
                <button
                  key={port}
                  type="button"
                  disabled={busy || startingPort !== null}
                  onClick={() => void exposePort(port)}
                  className="btn-tactile rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground hover:bg-surface-hover hover:text-foreground disabled:opacity-45"
                >
                  :{port}
                </button>
              );
            })}
          </div>
        )}

        {error && (
          <p className="rounded-md bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive">
            {error}
          </p>
        )}

        {tunnels.length > 0 && (
          <div className="flex flex-col gap-1.5 border-t border-border pt-2.5">
            {tunnels.map((t) => (
              <div
                key={t.port}
                className="flex items-center gap-2 rounded-md bg-muted/60 px-2.5 py-2"
              >
                <span
                  className={cn(
                    "size-2 shrink-0 rounded-full",
                    t.status === "active" && "bg-emerald-500",
                    t.status === "starting" && "animate-pulse bg-amber-500",
                    t.status === "error" && "bg-destructive",
                  )}
                />
                <span className="shrink-0 font-mono text-xs font-medium text-foreground">
                  :{t.port}
                </span>
                <div className="min-w-0 flex-1">
                  {t.url ? (
                    <a
                      href={t.url}
                      target="_blank"
                      rel="noreferrer"
                      className="block truncate font-mono text-[11px] text-primary hover:underline"
                      title={t.url}
                    >
                      {t.url.replace(/^https:\/\//, "")}
                    </a>
                  ) : (
                    <span className="text-[11px] text-muted-foreground">
                      {t.status === "starting" ? "Opening tunnel…" : (t.error ?? "Unavailable")}
                    </span>
                  )}
                </div>
                {t.url && (
                  <>
                    <button
                      type="button"
                      title="Copy URL"
                      onClick={() => void copyUrl(t.port, t.url!)}
                      className="btn-tactile grid size-6 shrink-0 place-items-center rounded text-muted-foreground hover:bg-surface-hover hover:text-foreground"
                    >
                      {copiedPort === t.port ? (
                        <Check className="size-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="size-3.5" />
                      )}
                    </button>
                    <a
                      href={t.url}
                      target="_blank"
                      rel="noreferrer"
                      title="Open in new tab"
                      className="btn-tactile grid size-6 shrink-0 place-items-center rounded text-muted-foreground hover:bg-surface-hover hover:text-foreground"
                    >
                      <ExternalLink className="size-3.5" />
                    </a>
                  </>
                )}
                <button
                  type="button"
                  title="Stop tunnel"
                  onClick={() => void stopTunnel(t.port)}
                  className="btn-tactile grid size-6 shrink-0 place-items-center rounded text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
                >
                  <X className="size-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        <p className="text-[11px] leading-snug text-faint">
          Exposed URLs are public while active and close when stopped or when the daemon exits.
        </p>
      </PopoverContent>
    </Popover>
  );
}
