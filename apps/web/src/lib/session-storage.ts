export interface StoredReconnectSession {
  relayUrl: string;
  roomId: string;
  reconnectToken: string;
  reconnectExpiresAt: number;
  workspaceName: string;
}

const SESSION_KEY = "browcode:active-session";
const RELAY_URL_KEY = "browcode:relay-url";

/** Default relay URL from Vite env or local development relay server. */
export function getDefaultRelayUrl(): string {
  const fromStorage =
    typeof window !== "undefined" ? window.localStorage.getItem(RELAY_URL_KEY) : null;
  if (fromStorage) return fromStorage;
  const fromEnv = (import.meta.env.VITE_BROWCODE_RELAY_URL as string | undefined)?.trim();
  const fallback = import.meta.env.DEV
    ? "ws://127.0.0.1:8787/ws"
    : "wss://relay.browcode.sukhjitsingh.tech/ws";
  return fromEnv || fallback;
}

/** Persist preferred relay URL across sessions. */
export function saveRelayUrlPreference(url: string): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(RELAY_URL_KEY, url.trim());
}

/** Save short-lived reconnect credentials in sessionStorage for seamless page reloads. */
export function saveReconnectSession(session: StoredReconnectSession): void {
  if (typeof window === "undefined") return;
  window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

/** Read a valid, non-expired reconnect session from sessionStorage if present. */
export function loadReconnectSession(): StoredReconnectSession | null {
  if (typeof window === "undefined") return null;
  const raw = window.sessionStorage.getItem(SESSION_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as StoredReconnectSession;
    if (!parsed.roomId || !parsed.reconnectToken || Date.now() > parsed.reconnectExpiresAt) {
      window.sessionStorage.removeItem(SESSION_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/** Clear stored reconnect credentials on explicit disconnect. */
export function clearReconnectSession(): void {
  if (typeof window === "undefined") return;
  window.sessionStorage.removeItem(SESSION_KEY);
}
