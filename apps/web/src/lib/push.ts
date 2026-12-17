export type PushStatus =
  | "unsupported"
  /** iOS only allows web push for a site added to the Home Screen. */
  | "needs-install"
  | "denied"
  | "off"
  | "on";

export function isIos(): boolean {
  const ua = navigator.userAgent;
  // iPadOS reports a Mac user agent but has touch points.
  return /iPad|iPhone|iPod/.test(ua) || (ua.includes("Macintosh") && navigator.maxTouchPoints > 1);
}

export function isStandalone(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function pushBlocker(): PushStatus | null {
  if (!window.isSecureContext || !("serviceWorker" in navigator)) return "unsupported";
  if (isIos() && !isStandalone()) return "needs-install";
  if (!("PushManager" in window) || !("Notification" in window)) return "unsupported";
  return null;
}

export async function registerServiceWorker(): Promise<ServiceWorkerRegistration> {
  return navigator.serviceWorker.register("/sw.js");
}

export function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const padded = value + "=".repeat((4 - (value.length % 4)) % 4);
  const raw = atob(padded.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

export function bytesToBase64Url(buffer: ArrayBuffer | null): string {
  if (!buffer) return "";
  let s = "";
  for (const b of new Uint8Array(buffer)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export interface VapidKeys {
  publicKey: string;
  privateKey: string;
}

const VAPID_STORAGE_KEY = "browcode-push-vapid";

/**
 * The browser's own VAPID key pair, made once and sent to every daemon it pairs with. That
 * lets a single push subscription work with all of them.
 */
export async function getOrCreateVapid(): Promise<VapidKeys> {
  try {
    const saved = JSON.parse(localStorage.getItem(VAPID_STORAGE_KEY) ?? "null") as Partial<VapidKeys> | null;
    if (saved?.publicKey && saved.privateKey) return { publicKey: saved.publicKey, privateKey: saved.privateKey };
  } catch {
    // Unreadable: make a new pair.
  }
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const publicKey = bytesToBase64Url(await crypto.subtle.exportKey("raw", pair.publicKey));
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  if (!jwk.d) throw new Error("Could not create notification keys.");
  const keys = { publicKey, privateKey: jwk.d };
  localStorage.setItem(VAPID_STORAGE_KEY, JSON.stringify(keys));
  return keys;
}
