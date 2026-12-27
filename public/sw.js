self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys
        .filter((key) => key.startsWith("freshamade-shell-") && key !== "freshamade-shell-v7")
        .map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});
const PUBLIC_DATA_CACHE = "freshmade-public-data-v1";
const PUBLIC_DATA_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const PUBLIC_DATA_CACHE_LIMIT = 12;

function isPublicDataRequest(url) {
  return url.pathname === "/api/market"
    || url.pathname === "/api/campaign-placements"
    || (url.pathname === "/api/ad-campaigns" && url.searchParams.get("placement") === "sponsored_listing");
}

async function fetchAndCachePublicData(request) {
  const response = await fetch(request);
  const cacheControl = response.headers.get("cache-control") || "";
  const contentType = response.headers.get("content-type") || "";
  if (!response.ok || !contentType.includes("application/json")
    || !/\bpublic\b/i.test(cacheControl) || /\b(private|no-store)\b/i.test(cacheControl)) {
    return response;
  }

  const cache = await caches.open(PUBLIC_DATA_CACHE);
  const headers = new Headers(response.headers);
  headers.set("X-Fetcha-Cached-At", String(Date.now()));
  await cache.put(request, new Response(response.clone().body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  }));

  const requests = await cache.keys();
  if (requests.length > PUBLIC_DATA_CACHE_LIMIT) {
    const cachedEntries = await Promise.all(requests.map(async (key) => ({
      key,
      cachedAt: Number((await cache.match(key))?.headers.get("X-Fetcha-Cached-At") || 0),
    })));
    cachedEntries.sort((left, right) => left.cachedAt - right.cachedAt);
    await Promise.all(cachedEntries.slice(0, requests.length - PUBLIC_DATA_CACHE_LIMIT).map(({ key }) => cache.delete(key)));
  }
  return response;
}

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin) return;
  if (isPublicDataRequest(url)) {
    const update = fetchAndCachePublicData(event.request);
    event.waitUntil(update.then(() => undefined).catch((error) => {
      console.warn("Could not refresh cached public Fetcha listings.", error);
    }));
    event.respondWith((async () => {
      const cache = await caches.open(PUBLIC_DATA_CACHE);
      const cached = await cache.match(event.request);
      const cachedAt = Number(cached?.headers.get("X-Fetcha-Cached-At") || 0);
      if (cached && event.request.cache !== "reload" && Date.now() - cachedAt <= PUBLIC_DATA_MAX_AGE_MS) return cached;
      try {
        const refreshed = await update;
        return !refreshed.ok && cached ? cached : refreshed;
      } catch (error) {
        if (cached) return cached;
        throw error;
      }
    })());
    return;
  }
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/vendor") || url.pathname.startsWith("/driver") || url.pathname.startsWith("/admin") || url.pathname.startsWith("/checkout")) return;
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
    ...(payload.tag ? { tag: payload.tag, renotify: true } : {}),
    requireInteraction: true,
    vibrate: [100, 50, 100],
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
