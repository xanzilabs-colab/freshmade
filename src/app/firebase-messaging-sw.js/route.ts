import { SDK_VERSION } from "firebase/app";
import { getFirebaseWebConfig } from "@/lib/firebase-web-config";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  const config = getFirebaseWebConfig();
  if (!config) return new Response("Firebase web messaging is not configured.", { status: 503 });
  const script = `
importScripts("https://www.gstatic.com/firebasejs/${SDK_VERSION}/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/${SDK_VERSION}/firebase-messaging-compat.js");
self.addEventListener("notificationclick", (event) => {
  event.stopImmediatePropagation();
  event.notification.close();
  event.waitUntil((async () => {
    const requested = new URL(event.notification.data && event.notification.data.url || "/", self.location.origin);
    const target = requested.origin === self.location.origin ? requested : new URL("/", self.location.origin);
    const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of clients) {
      if (new URL(client.url).origin !== self.location.origin) continue;
      try {
        const navigated = await client.navigate(target.href);
        await (navigated || client).focus();
        return;
      } catch (error) {
        console.warn("Could not open the notification destination.", error);
      }
    }
    await self.clients.openWindow(target.href);
  })());
});
firebase.initializeApp(${JSON.stringify(config)});
const messaging = firebase.messaging();
messaging.onBackgroundMessage((payload) => {
  const title = payload.notification && payload.notification.title || "Fetcha update";
  const body = payload.notification && payload.notification.body || "";
  const url = payload.data && payload.data.url || "/";
  return self.registration.showNotification(title, {
    body,
    icon: "/icons/fetcha-192.png",
    badge: "/icons/fetcha-192.png",
    data: { url },
    requireInteraction: true,
    renotify: true,
    vibrate: [100, 50, 100]
  });
});
self.addEventListener("install", () => self.skipWaiting());
`;
  return new Response(script, {
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "no-store",
      "Service-Worker-Allowed": "/",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
