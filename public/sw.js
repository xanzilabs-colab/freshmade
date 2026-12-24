self.addEventListener("install", (event) => {
  event.waitUntil(caches.open("freshamade-shell-v7").then((cache) => cache.addAll([
    "/",
    "/offline.html",
    "/fetcha-assets/logo-teal.png",
    "/fetcha-assets/runner-teal.png",
    "/icons/fetcha-192.png?v=3",
    "/icons/fetcha-512.png?v=3",
    "/icons/fetcha-maskable-512.png?v=3",
  ])));
  self.skipWaiting();
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys
        .filter((key) => key.startsWith("freshamade-shell-") && key !== "freshamade-shell-v7")
        .map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/") || url.pathname.startsWith("/vendor") || url.pathname.startsWith("/driver") || url.pathname.startsWith("/admin") || url.pathname.startsWith("/checkout")) return;
  event.respondWith(fetch(event.request).catch(async () => {
    const cache = await caches.open("freshamade-shell-v7");
    return (await cache.match(event.request)) || (await cache.match("/offline.html"));
  }));
});
self.addEventListener("push", (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch { payload = { title: "Fetcha", body: event.data?.text() ?? "" }; }
  event.waitUntil(self.registration.showNotification(payload.title || "Fetcha", {
    body: payload.body || "",
    icon: "/icons/fetcha-192.png?v=3",
    badge: "/icons/fetcha-192.png?v=3",
    tag: payload.tag || "fetcha",
    renotify: true,
    data: { url: payload.url || "/" },
  }));
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const payloadUrl = event.notification.data?.url || "/";
    const parsedTarget = new URL(payloadUrl, self.location.origin);
    const target = new URL(parsedTarget.pathname + parsedTarget.search + parsedTarget.hash, self.location.origin);
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const windowClient of windows) {
      if (new URL(windowClient.url).origin !== self.location.origin) continue;
      try {
        const navigatedClient = await windowClient.navigate(target.href);
        await (navigatedClient ?? windowClient).focus();
        return;
      } catch (error) {
        console.warn("Could not navigate the open Fetcha app to the notification target.", error);
      }
    }
    await self.clients.openWindow(target.href);
  })());
});
