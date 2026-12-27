import { afterEach, describe, expect, it, vi } from "vitest";
import { cachedFetch, clearClientReadCache, peekCachedJson, refreshCachedFetch, subscribeClientReadCache } from "@/lib/client-read-cache";

afterEach(() => {
  clearClientReadCache();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("client read cache", () => {
  it("reuses successful JSON GETs in memory", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ value: 42 }), {
      headers: { "Content-Type": "application/json" },
    }));
    vi.stubGlobal("fetch", fetchMock);

    const first = await cachedFetch("/api/vendor/menu");
    const second = await cachedFetch("/api/vendor/menu");

    expect(await first.json()).toEqual({ value: 42 });
    expect(await second.json()).toEqual({ value: 42 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(peekCachedJson("/api/vendor/menu")).toEqual({ value: 42 });
  });

  it("reuses location-specific private market data on page revisits", async () => {
    const url = "/api/market?lat=-23.8&lng=29.5";
    const policy = { maxAgeMs: 60_000, staleWhileRevalidateMs: Number.POSITIVE_INFINITY };
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ vendors: ["shop"] }), {
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "private, max-age=60, stale-while-revalidate=300",
      },
    }));
    vi.stubGlobal("fetch", fetchMock);

    const first = await cachedFetch(url, undefined, policy);
    const second = await cachedFetch(url, undefined, policy);

    expect(await first.json()).toEqual({ vendors: ["shop"] });
    expect(await second.json()).toEqual({ vendors: ["shop"] });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(peekCachedJson(url, policy)).toEqual({ vendors: ["shop"] });
  });

  it("uses the browser cache for opted-in reads and reloads stale entries", async () => {
    const url = "/api/market?lat=-23.8&lng=29.5";
    const policy = { maxAgeMs: 1, staleWhileRevalidateMs: 10_000, browserCache: true };
    const now = Date.now();
    const nowSpy = vi.spyOn(Date, "now").mockReturnValue(now);
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ version: 1 }), {
        headers: { "Content-Type": "application/json", "Cache-Control": "private, max-age=1" },
      }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ version: 2 }), {
        headers: { "Content-Type": "application/json", "Cache-Control": "private, max-age=1" },
      }));
    vi.stubGlobal("fetch", fetchMock);

    const first = await cachedFetch(url, undefined, policy);
    nowSpy.mockReturnValue(now + 2);
    const stale = await cachedFetch(url, undefined, policy);

    expect(await first.json()).toEqual({ version: 1 });
    expect(await stale.json()).toEqual({ version: 1 });
    expect(fetchMock).toHaveBeenNthCalledWith(1, url, { cache: "default" });
    expect(fetchMock).toHaveBeenNthCalledWith(2, url, { cache: "reload" });
  });

  it("never caches explicit no-store reads or mutations", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ value: 1 }), {
      headers: { "Content-Type": "application/json" },
    }));
    vi.stubGlobal("fetch", fetchMock);

    await cachedFetch("/api/orders", { cache: "no-store" });
    await cachedFetch("/api/orders", { cache: "no-store" });
    await cachedFetch("/api/vendor/menu", { method: "POST" });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(peekCachedJson("/api/orders")).toBeNull();
  });

  it("does not cache responses marked no-store and clears account-scoped reads", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ secret: "private" }), {
      headers: { "Content-Type": "application/json", "Cache-Control": "private, no-store" },
    }));
    vi.stubGlobal("fetch", fetchMock);

    await cachedFetch("/api/vendor/menu");
    expect(peekCachedJson("/api/vendor/menu")).toBeNull();
    clearClientReadCache();

    expect(peekCachedJson("/api/vendor/menu")).toBeNull();
  });

  it("persists opted-in private reads per user and refreshes them on demand", async () => {
    const url = "/api/account/wallet";
    const policy = {
      maxAgeMs: 60_000,
      staleWhileRevalidateMs: 60_000,
      cacheNoStore: true,
      persist: true,
      scope: "customer-1",
    };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ balance: 10 }), {
        headers: { "Content-Type": "application/json", "Cache-Control": "private, no-store" },
      }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ balance: 20 }), {
        headers: { "Content-Type": "application/json", "Cache-Control": "private, no-store" },
      }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ vendors: ["shop"] }), {
        headers: { "Content-Type": "application/json", "Cache-Control": "private, no-store" },
      }));
    const listener = vi.fn();
    const unsubscribe = subscribeClientReadCache(listener);
    const persisted = new Map<string, string>();
    const localStorage = {
      get length() { return persisted.size; },
      getItem: (key: string) => persisted.get(key) ?? null,
      setItem: (key: string, value: string) => { persisted.set(key, value); },
      removeItem: (key: string) => { persisted.delete(key); },
      key: (index: number) => [...persisted.keys()][index] ?? null,
    };
    vi.stubGlobal("window", { localStorage });
    vi.stubGlobal("fetch", fetchMock);

    try {
      const first = await cachedFetch(url, { cache: "no-store" }, policy);
      expect(await first.json()).toEqual({ balance: 10 });
      expect(peekCachedJson(url, policy)).toEqual({ balance: 10 });
      expect(peekCachedJson(url, { ...policy, scope: "customer-2" })).toBeNull();
      expect(window.localStorage.length).toBeGreaterThan(0);

      const refreshed = await refreshCachedFetch(url, { cache: "no-store" }, policy);
      expect(await refreshed.json()).toEqual({ balance: 20 });
      expect(peekCachedJson(url, policy)).toEqual({ balance: 20 });
      expect(listener).toHaveBeenCalledWith(url, "customer-1");

      const publicPolicy = { ...policy, scope: "public" };
      await cachedFetch("/api/market", { cache: "no-store" }, publicPolicy);
      clearClientReadCache({ preservePublic: true });
      expect(peekCachedJson(url, policy)).toBeNull();
      expect(peekCachedJson("/api/market", publicPolicy)).toEqual({ vendors: ["shop"] });
      expect(window.localStorage.length).toBeGreaterThan(0);

      clearClientReadCache();
      expect(window.localStorage.length).toBe(0);
    } finally {
      unsubscribe();
    }
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("retains more than eight persisted reads within the storage budget", async () => {
    const persisted = new Map<string, string>();
    const localStorage = {
      get length() { return persisted.size; },
      getItem: (key: string) => persisted.get(key) ?? null,
      setItem: (key: string, value: string) => { persisted.set(key, value); },
      removeItem: (key: string) => { persisted.delete(key); },
      key: (index: number) => [...persisted.keys()][index] ?? null,
    };
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => new Response(JSON.stringify({ url: String(input) }), {
      headers: { "Content-Type": "application/json", "Cache-Control": "private, no-store" },
    }));
    vi.stubGlobal("window", { localStorage });
    vi.stubGlobal("fetch", fetchMock);

    const policy = { cacheNoStore: true, persist: true, scope: "customer-1" };
    for (let index = 0; index < 10; index += 1) {
      await cachedFetch(`/api/account/snapshot-${index}`, { cache: "no-store" }, policy);
    }

    expect(localStorage.length).toBe(11);
  });
});
