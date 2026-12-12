self.addEventListener("install", (event) => {
  event.waitUntil(caches.open("freshamade-shell-v3").then((cache) => cache.addAll(["/", "/offline.html"])));
  self.skipWaiting();
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys
        .filter((key) => key.startsWith("freshamade-shell-") && key !== "freshamade-shell-v3")
        .map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/") || url.pathname.startsWith("/vendor") || url.pathname.startsWith("/driver") || url.pathname.startsWith("/admin") || url.pathname.startsWith("/checkout")) return;
  event.respondWith(fetch(event.request).catch(async () => {
    const cache = await caches.open("freshamade-shell-v3");
    return (await cache.match(event.request)) || (await cache.match("/offline.html"));
  }));
});
self.addEventListener("push", (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch { payload = { title: "FreshMade", body: event.data?.text() ?? "" }; }
  event.waitUntil(self.registration.showNotification(payload.title || "FreshMade", { body: payload.body || "", data: { url: payload.url || "/" } }));
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(clients.openWindow(event.notification.data?.url || "/"));
});
