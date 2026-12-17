/* Browcode service worker: shows push notifications sent by the daemon. */

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title = typeof data.title === "string" && data.title ? data.title : "Browcode";
  const sessionId = typeof data.sessionId === "string" ? data.sessionId : "";
  const options = {
    body: typeof data.body === "string" ? data.body : "",
    // One notification per chat and kind; a newer one replaces the older and alerts again.
    tag: sessionId ? `${data.kind || "event"}:${sessionId}` : data.kind || "browcode",
    renotify: true,
    icon: "/favicon.svg",
    data: { sessionId, adapterId: typeof data.adapterId === "string" ? data.adapterId : "" },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = event.notification.data || {};
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const existing = windows.find((c) => "focus" in c) || windows[0];
      if (existing) {
        await existing.focus();
        if (target.sessionId) existing.postMessage({ type: "browcode:open-session", ...target });
        return;
      }
      await self.clients.openWindow("/");
    })(),
  );
});
