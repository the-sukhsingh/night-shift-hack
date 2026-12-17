import { parsePairingFragment } from "@nightshift/crypto";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeftIcon, ArrowRightIcon, CheckIcon, CopyIcon, LockIcon } from "@phosphor-icons/react";
import { useEffect, useId, useState } from "react";
import { BrowcodeMark } from "@/components/BrowcodeLogo";
import { PairMeshWave } from "@/components/landing/pair-mesh";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { getDefaultRelayUrl, loadReconnectSession } from "@/lib/session-storage";
import { LANDING_ORIGIN, SITE_MODE } from "@/lib/site-config";
import { useBrowcodeStore } from "@/stores/browcode-store";

export function PairPage() {
  const navigate = useNavigate();
  const connect = useBrowcodeStore((s) => s.connect);
  const restoreSession = useBrowcodeStore((s) => s.restoreSession);

  const pairingId = useId();
  const relayId = useId();
  const errorId = useId();

  useEffect(() => {
    document.title = "Pair Workspace — Browcode";
  }, []);

  const [pairingInput, setPairingInput] = useState("");
  const [relayUrl, setRelayUrl] = useState(() => getDefaultRelayUrl());
  const [editingRelay, setEditingRelay] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const savedSession = loadReconnectSession();

  const daemonCommand = `npx browcode ./project --relay ${relayUrl}`;

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    try {
      const trimmed = pairingInput.trim();
      const fragmentPart = trimmed.includes("#") ? trimmed.split("#")[1] ?? "" : trimmed;
      const parsed = parsePairingFragment(fragmentPart);

      setBusy(true);
      await connect({
        relayUrl: relayUrl.trim(),
        roomId: parsed.roomId,
        secret: parsed.secret,
        mode: "pair",
      });
      void navigate({ to: "/ide" });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleResume = async () => {
    setBusy(true);
    setError(null);
    const ok = await restoreSession();
    setBusy(false);
    if (ok) {
      void navigate({ to: "/ide" });
    } else {
      setError("Saved session expired or daemon is offline. Please pair again.");
    }
  };

  const copyCommand = async () => {
    try {
      await navigator.clipboard.writeText(daemonCommand);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard can be unavailable on insecure origins; the command stays selectable.
    }
  };

  return (
    <div className="relative flex h-full overflow-y-auto bg-background p-6">
      <PairMeshWave className="pointer-events-none fixed inset-0 z-0 h-full w-full" />
      {SITE_MODE === "app" ? (
        <a
          href={LANDING_ORIGIN}
          className="absolute top-4 left-4 z-10 flex items-center gap-1.5 rounded-sm text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary"
        >
          <ArrowLeftIcon className="size-3.5" />Home
        </a>
      ) : (
        <Link
          to="/"
          className="absolute top-4 left-4 z-10 flex items-center gap-1.5 rounded-sm text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary"
        >
          <ArrowLeftIcon className="size-3.5" />Home
        </Link>
      )}
      <ThemeToggle className="absolute top-4 right-4 z-10" />
      <main className="relative z-10 m-auto flex w-full max-w-[420px] flex-col">
        <div className="rounded-2xl bg-card/95 p-7 shadow-[0_18px_50px_-16px_rgba(15,23,42,0.14)] ring-1 ring-border/70 backdrop-blur-md dark:shadow-[0_24px_60px_-18px_rgba(0,0,0,0.65)]">
          <header className="mb-6 flex select-none flex-col items-start gap-3.5">
            <BrowcodeMark size={38} />
            <div className="space-y-1">
              <h1 className="text-xl font-semibold tracking-tight text-foreground">
                Connect to Browcode
              </h1>
              <p className="text-sm leading-relaxed text-muted-foreground">
                Paste the pairing link or code your daemon printed.
              </p>
            </div>
          </header>

        {savedSession && (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleResume()}
              className="btn-tactile group flex w-full items-center gap-3 rounded-lg bg-card px-3 py-2.5 text-left shadow-xs ring-1 ring-line outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-foreground">
                  Resume {savedSession.workspaceName}
                </span>
                <span className="block truncate font-mono text-xs text-muted-foreground">
                  {savedSession.roomId.slice(0, 12)}…
                </span>
              </span>
              <ArrowRightIcon className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
            </button>
            <div className="my-5 flex select-none items-center gap-3 text-xs text-muted-foreground">
              <span className="h-px flex-1 bg-border" />
              or pair a new workspace
              <span className="h-px flex-1 bg-border" />
            </div>
          </>
        )}

        <form onSubmit={(e) => void handleConnect(e)} className="flex flex-col gap-3">
          <label htmlFor={pairingId} className="sr-only">
            Pairing link or code
          </label>
          <Input
            id={pairingId}
            autoFocus
            autoComplete="off"
            spellCheck={false}
            value={pairingInput}
            onChange={(e) => setPairingInput(e.target.value)}
            placeholder="Pairing link or code"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            className="h-10 rounded-xl px-3.5 font-mono text-sm md:text-sm"
          />

          {editingRelay && (
            <div className="flex flex-col gap-1.5">
              <label htmlFor={relayId} className="text-xs text-muted-foreground">
                Relay server
              </label>
              <Input
                id={relayId}
                autoFocus
                spellCheck={false}
                value={relayUrl}
                onChange={(e) => setRelayUrl(e.target.value)}
                placeholder="ws://127.0.0.1:8787/ws"
                className="h-9 px-3 font-mono text-xs md:text-xs"
              />
            </div>
          )}

          {error && (
            <p id={errorId} role="alert" className="text-xs leading-relaxed text-destructive">
              {error}
            </p>
          )}

          <Button
            type="submit"
            disabled={busy || !pairingInput.trim()}
            variant="default" size="lg" className="btn-tactile h-10 w-full rounded-xl"
          >
            {busy ? (
              <>
                <Spinner className="size-3.5" />
                Connecting…
              </>
            ) : (
              <>
                Connect
                <ArrowRightIcon className="size-3.5" />
              </>
            )}
          </Button>

          {!editingRelay && (
            <p className="flex min-w-0 select-none items-center justify-center gap-1.5 text-[11.5px] text-muted-foreground">
              <span className="shrink-0">Relay</span>
              <span className="truncate font-mono text-foreground/70">{relayUrl}</span>
              <button
                type="button"
                onClick={() => setEditingRelay(true)}
                className="shrink-0 rounded-sm text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                Change
              </button>
            </p>
          )}
        </form>

        <div className="mt-6 flex flex-col gap-2 border-t border-border/70 pt-5">
          <span className="select-none text-xs text-muted-foreground">
            No daemon running? Start one in your project:
          </span>
          <div className="flex items-center gap-2 rounded-xl bg-muted/80 py-1.5 pr-1.5 pl-3 ring-1 ring-border/50">
            <code className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-foreground/90">
              {daemonCommand}
            </code>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              onClick={() => void copyCommand()}
              aria-label={copied ? "Copied" : "Copy command"}
              className="shrink-0 text-muted-foreground hover:text-foreground"
            >
              {copied ? <CheckIcon /> : <CopyIcon />}
            </Button>
          </div>
        </div>
        </div>

        <p className="mt-4 flex select-none items-center justify-center gap-1.5 text-xs text-muted-foreground">
          <LockIcon className="size-3.5 shrink-0" />
          End-to-end encrypted. The relay only sees ciphertext.
        </p>
      </main>
    </div>
  );
}
