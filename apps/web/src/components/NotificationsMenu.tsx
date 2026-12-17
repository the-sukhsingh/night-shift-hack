import { BellIcon, BellSlashIcon } from "@phosphor-icons/react";
import * as React from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  base64UrlToBytes,
  bytesToBase64Url,
  getOrCreateVapid,
  pushBlocker,
  registerServiceWorker,
  type PushStatus,
} from "../lib/push.js";
import { useBrowcodeStore } from "../stores/browcode-store.js";

const PRESENCE_HEARTBEAT_MS = 20_000;

const BLOCKED_TEXT: Partial<Record<PushStatus, string>> = {
  unsupported: "This browser does not support push notifications.",
  "needs-install":
    "On iPhone and iPad, add Browcode to your Home Screen first (Share, then Add to Home Screen), then open it from there and turn notifications on.",
  denied: "Notifications are blocked for this site. Allow them in your browser or system settings, then try again.",
};

/**
 * Turns push notifications on or off for this browser. The daemon sends them when the agent
 * needs approval, asks a question, finishes, or fails.
 */
export function NotificationsMenu() {
  const transport = useBrowcodeStore((s) => s.transport);
  const selectAgentSession = useBrowcodeStore((s) => s.selectAgentSession);
  const [status, setStatus] = React.useState<PushStatus>("off");
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);
  const endpointRef = React.useRef<string | null>(null);

  const rpc = transport?.rpc;

  // Work out the current state, and keep an existing subscription in sync with this daemon.
  React.useEffect(() => {
    if (!rpc) return;
    let cancelled = false;
    void (async () => {
      const blocker = pushBlocker();
      if (blocker) return !cancelled && setStatus(blocker);
      if (Notification.permission === "denied") return !cancelled && setStatus("denied");
      try {
        const reg = await registerServiceWorker();
        const sub = await reg.pushManager.getSubscription();
        if (!sub || Notification.permission !== "granted") return !cancelled && setStatus("off");
        const vapid = await getOrCreateVapid();
        if (bytesToBase64Url(sub.options.applicationServerKey) !== vapid.publicKey) {
          // Made with keys this browser no longer has (storage was cleared); start over.
          await sub.unsubscribe();
          return !cancelled && setStatus("off");
        }
        await rpc.call("push.subscribe", { subscription: sub.toJSON() as never, vapid });
        endpointRef.current = sub.endpoint;
        if (!cancelled) setStatus("on");
      } catch {
        if (!cancelled) setStatus("off");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [rpc]);

  // Tell the daemon when this tab is in view, so it does not push what the user is looking at.
  React.useEffect(() => {
    if (!rpc || status !== "on") return;
    const report = () => {
      const endpoint = endpointRef.current;
      if (!endpoint) return;
      const focused = document.visibilityState === "visible" && document.hasFocus();
      void rpc.call("push.presence", { endpoint, focused }).catch(() => {});
    };
    report();
    const timer = window.setInterval(report, PRESENCE_HEARTBEAT_MS);
    document.addEventListener("visibilitychange", report);
    window.addEventListener("focus", report);
    window.addEventListener("blur", report);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", report);
      window.removeEventListener("focus", report);
      window.removeEventListener("blur", report);
    };
  }, [rpc, status]);

  // A tapped notification asks the open tab to show its chat.
  React.useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; sessionId?: string } | null;
      if (data?.type === "browcode:open-session" && data.sessionId) void selectAgentSession(data.sessionId);
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, [selectAgentSession]);

  const enable = async () => {
    if (!rpc) return;
    setBusy(true);
    setMessage(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setStatus(permission === "denied" ? "denied" : "off");
        return;
      }
      const reg = await registerServiceWorker();
      await navigator.serviceWorker.ready;
      const vapid = await getOrCreateVapid();
      const existing = await reg.pushManager.getSubscription();
      if (existing && bytesToBase64Url(existing.options.applicationServerKey) !== vapid.publicKey) {
        await existing.unsubscribe();
      }
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: base64UrlToBytes(vapid.publicKey),
        }));
      await rpc.call("push.subscribe", { subscription: sub.toJSON() as never, vapid });
      endpointRef.current = sub.endpoint;
      setStatus("on");
      await rpc.call("push.test", { endpoint: sub.endpoint }).catch(() => {});
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Could not turn notifications on.");
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    if (!rpc) return;
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await rpc.call("push.unsubscribe", { endpoint: sub.endpoint }).catch(() => {});
        await sub.unsubscribe();
      }
      endpointRef.current = null;
      setStatus("off");
    } finally {
      setBusy(false);
    }
  };

  const sendTest = async () => {
    const endpoint = endpointRef.current;
    if (!rpc || !endpoint) return;
    setMessage(null);
    try {
      await rpc.call("push.test", { endpoint });
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "The test notification failed.");
    }
  };

  const on = status === "on";
  const blockedText = BLOCKED_TEXT[status];

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            aria-label="Notifications"
            className="btn-tactile grid size-7 place-items-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary"
          />
        }
      >
        {on ? <BellIcon className="size-4 text-primary" /> : <BellSlashIcon className="size-4" />}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Notifications</DropdownMenuLabel>
          {blockedText ? (
            <div className="px-2 py-1.5 text-sm text-muted-foreground">{blockedText}</div>
          ) : on ? (
            <>
              <div className="px-2 py-1.5 text-sm text-muted-foreground">
                You get a notification when the agent needs you or finishes.
              </div>
              <DropdownMenuItem disabled={busy} onClick={() => void sendTest()}>
                Send a test notification
              </DropdownMenuItem>
              <DropdownMenuItem disabled={busy} onClick={() => void disable()}>
                Turn off on this device
              </DropdownMenuItem>
            </>
          ) : (
            <>
              <div className="px-2 py-1.5 text-sm text-muted-foreground">
                Get notified when the agent needs your approval, asks a question, or finishes.
              </div>
              <DropdownMenuItem disabled={busy || !rpc} onClick={() => void enable()}>
                Turn on for this device
              </DropdownMenuItem>
            </>
          )}
          {message && <div className="px-2 py-1.5 text-sm text-destructive">{message}</div>}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
