"use client";

import { clearCustomerOrderSnapshots } from "@/lib/customer-order-cache";

type CachedResponse = {
  body: string;
  headers: [string, string][];
  status: number;
  statusText: string;
  savedAt: number;
};

type CachePolicy = { maxAgeMs?: number; staleWhileRevalidateMs?: number; browserCache?: boolean };

const responses = new Map<string, CachedResponse>();
const inFlight = new Map<string, Promise<Response>>();
const DEFAULT_POLICY = { maxAgeMs: 5_000, staleWhileRevalidateMs: 20_000 };
let cacheEpoch = 0;

function responseFromCache(entry: CachedResponse) {
  return new Response(entry.body, {
    status: entry.status,
    statusText: entry.statusText,
    headers: entry.headers,
  });
}

function keyFor(input: RequestInfo | URL) {
  return typeof input === "string" || input instanceof URL ? input.toString() : input.url;
}

export function peekCachedJson<T>(url: string, policy: CachePolicy = DEFAULT_POLICY): T | null {
  const entry = responses.get(url);
  const maxAgeMs = policy.maxAgeMs ?? DEFAULT_POLICY.maxAgeMs;
  const staleWhileRevalidateMs = policy.staleWhileRevalidateMs ?? DEFAULT_POLICY.staleWhileRevalidateMs;
  if (!entry || Date.now() - entry.savedAt > maxAgeMs + staleWhileRevalidateMs) return null;
  try {
    return JSON.parse(entry.body) as T;
  } catch {
    return null;
  }
}

export function clearClientReadCache() {
  cacheEpoch += 1;
  responses.clear();
  inFlight.clear();
  clearCustomerOrderSnapshots();
}

export async function cachedFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
  policy: CachePolicy = DEFAULT_POLICY,
): Promise<Response> {
  const method = init?.method ?? (input instanceof Request ? input.method : "GET");
  if (method.toUpperCase() !== "GET" || init?.cache === "no-store") return fetch(input, init);

  const url = keyFor(input);
  const entry = responses.get(url);
  const age = entry ? Date.now() - entry.savedAt : Number.POSITIVE_INFINITY;
  const maxAgeMs = policy.maxAgeMs ?? DEFAULT_POLICY.maxAgeMs;
  const staleWhileRevalidateMs = policy.staleWhileRevalidateMs ?? DEFAULT_POLICY.staleWhileRevalidateMs;
  if (entry && age <= maxAgeMs) return responseFromCache(entry);
  if (entry && age <= maxAgeMs + staleWhileRevalidateMs) {
    void refresh(url, input, init, policy.browserCache === true, true)
      .catch((error: unknown) => console.error("Background data refresh failed.", error));
    return responseFromCache(entry);
  }
  return refresh(url, input, init, policy.browserCache === true);
}

function refresh(url: string, input: RequestInfo | URL, init?: RequestInit, browserCache = false, revalidate = false): Promise<Response> {
  const pending = inFlight.get(url);
  if (pending) return pending.then((response) => response.clone());
  const epoch = cacheEpoch;
  const cache: RequestCache = browserCache ? (revalidate ? "reload" : "default") : "no-store";
  const requestInit = revalidate && init?.signal ? { ...init, signal: undefined } : init;
  const request = fetch(input, { ...requestInit, cache }).then(async (response) => {
    const body = await response.clone().text();
    const cacheControl = response.headers.get("cache-control") ?? "";
    if (epoch === cacheEpoch && response.ok && response.headers.get("content-type")?.includes("application/json") && !/\bno-store\b/i.test(cacheControl)) {
      responses.set(url, {
        body,
        headers: [...response.headers.entries()],
        status: response.status,
        statusText: response.statusText,
        savedAt: Date.now(),
      });
    } else if (epoch === cacheEpoch) {
      responses.delete(url);
    }
    return response;
  }).finally(() => {
    if (inFlight.get(url) === request) inFlight.delete(url);
  });
  inFlight.set(url, request);
  return request.then((response) => response.clone());
}
