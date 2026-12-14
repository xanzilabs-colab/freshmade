import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

type TestWindowClient = {
  url: string;
  navigate: (url: string) => Promise<TestWindowClient | null>;
  focus: () => Promise<void>;
};

type NotificationClickEvent = {
  notification: { data?: { url?: string }; close: () => void };
  waitUntil: (promise: Promise<unknown>) => void;
};

function serviceWorker() {
  const listeners = new Map<string, (event: NotificationClickEvent) => void>();
  const clients = {
    matchAll: vi.fn<() => Promise<TestWindowClient[]>>(),
    openWindow: vi.fn<(url: string) => Promise<unknown>>(),
  };
  const self = {
    location: { origin: "https://freshamade.co.za" },
    clients,
    addEventListener: (name: string, listener: (event: NotificationClickEvent) => void) => listeners.set(name, listener),
  };
  const source = readFileSync(resolve(process.cwd(), "public", "sw.js"), "utf8");
  runInNewContext(source, { self, URL, console });
  return { clients, click: listeners.get("notificationclick")! };
}

describe("service worker notification clicks", () => {
  it("navigates and focuses the open app at the notification URL", async () => {
    const app = {
      url: "https://freshamade.co.za/order",
      navigate: vi.fn(async () => app),
      focus: vi.fn(async () => undefined),
    };
    const { clients, click } = serviceWorker();
    clients.matchAll.mockResolvedValue([app]);
    let completed: Promise<unknown> | undefined;

    click({
      notification: { data: { url: "/parcels/1234" }, close: vi.fn() },
      waitUntil: (promise) => { completed = promise; },
    });
    await completed;

    expect(app.navigate).toHaveBeenCalledWith("https://freshamade.co.za/parcels/1234");
    expect(app.focus).toHaveBeenCalledOnce();
    expect(clients.openWindow).not.toHaveBeenCalled();
  });

  it("opens the target URL when no app window is open", async () => {
    const { clients, click } = serviceWorker();
    clients.matchAll.mockResolvedValue([]);
    let completed: Promise<unknown> | undefined;

    click({
      notification: { data: { url: "/parcels/1234" }, close: vi.fn() },
      waitUntil: (promise) => { completed = promise; },
    });
    await completed;

    expect(clients.openWindow).toHaveBeenCalledWith("https://freshamade.co.za/parcels/1234");
  });
});
