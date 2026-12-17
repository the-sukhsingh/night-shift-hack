import { parsePairingFragment } from "@nightshift/crypto";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { BrowcodeMark } from "../components/BrowcodeLogo.js";
import { ShieldAlertIcon, SpinnerIcon } from "../components/icons/index.js";
import { getDefaultRelayUrl } from "../lib/session-storage.js";
import { useBrowcodeStore } from "../stores/browcode-store.js";

export function ConnectPage() {
  const navigate = useNavigate();
  const connect = useBrowcodeStore((s) => s.connect);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const hash = window.location.hash;
    window.history.replaceState(null, "", window.location.pathname + window.location.search);

    if (!hash || hash.length < 4) {
      setError("Missing pairing fragment in URL.");
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        const parsed = parsePairingFragment(hash);
        const searchRelay = new URLSearchParams(window.location.search).get("relay");
        const relayUrl = searchRelay?.trim() || getDefaultRelayUrl();

        await connect({
          relayUrl,
          roomId: parsed.roomId,
          secret: parsed.secret,
          mode: "pair",
        });

        if (!cancelled) {
          void navigate({ to: "/ide", replace: true });
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err));
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [connect, navigate]);

  return (
    <div className="flex h-full select-none items-center justify-center bg-background p-4">
      <div className="w-full max-w-sm rounded-xl bg-surface p-6 text-center kumo-float">
        <BrowcodeMark size={36} className="mx-auto mb-4" />
        {error ? (
          <div className="space-y-3">
            <ShieldAlertIcon className="mx-auto h-7 w-7 text-destructive" accentColor="#ffaba8" />
            <h2 className="text-sm font-semibold text-foreground">Pairing Failed</h2>
            <p className="select-text text-xs text-danger-fg">{error}</p>
            <button
              type="button"
              onClick={() => void navigate({ to: "/pair" })}
              className="btn-tactile kumo-btn-primary h-9 rounded-lg px-3 text-base font-medium"
            >
              Back to Connect
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <SpinnerIcon className="mx-auto h-7 w-7 text-muted-foreground"  />
            <h2 className="text-sm font-semibold text-foreground">
              Connecting...
            </h2>
            <p className="text-xs text-muted-foreground">
              Verifying X25519 keys &amp; opening encrypted channel
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
