"use client";

import { clearCustomerOrderSnapshots } from "@/lib/customer-order-cache";

type CachedResponse = {
  body: string;
  headers: [string, string][];
  status: number;
  statusText: string;
  savedAt: number;
};

export type CachePolicy = {
  maxAgeMs?: number;
  staleWhileRevalidateMs?: number;
  browserCache?: boolean;
  cacheNoStore?: boolean;
  persist?: boolean;
  scope?: string;
};

type CacheListener = (url: string, scope?: string) => void;

const responses = new Map<string, CachedResponse>();
const inFlight = new Map<string, Promise<Response>>();
const listeners = new Set<CacheListener>();
const DEFAULT_POLICY = { maxAgeMs: 5_000, staleWhileRevalidateMs: 20_000 };
const PERSIST_PREFIX = "fetcha:client-read-cache:v1:";
const PERSIST_INDEX_KEY = `${PERSIST_PREFIX}index`;
const PERSISTED_ENTRY_LIMIT = 24;
const PERSISTED_BODY_LIMIT = 1_000_000;
const PERSISTED_STORAGE_LIMIT = 1_800_000;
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

function scopedKey(url: string, policy: CachePolicy) {
  if (policy.persist && policy.cacheNoStore && !policy.scope) {
    throw new Error("Persisted private reads require a user-specific cache scope.");
  }
  return policy.scope ? `${policy.scope}\u0000${url}` : url;
}

function storageKey(key: string) {
  return `${PERSIST_PREFIX}${encodeURIComponent(key)}`;
}

function readPersistedEntry(key: string): CachedResponse | null {
  try {
    const raw = window.localStorage.getItem(storageKey(key));
    if (!raw) return null;
    const entry = JSON.parse(raw) as Partial<CachedResponse>;
    if (typeof entry.body !== "string"
      || !Array.isArray(entry.headers)
      || typeof entry.status !== "number"
      || typeof entry.statusText !== "string"
      || typeof entry.savedAt !== "number") {
      window.localStorage.removeItem(storageKey(key));
      return null;
    }
    return entry as CachedResponse;
  } catch (error) {
    console.warn("Could not read cached Fetcha data from device storage.", error);
    return null;
  }
}

function removePersistedEntry(key: string) {
  try {
    window.localStorage.removeItem(storageKey(key));
    const index = JSON.parse(window.localStorage.getItem(PERSIST_INDEX_KEY) ?? "[]") as string[];
    window.localStorage.setItem(PERSIST_INDEX_KEY, JSON.stringify(index.filter((item) => item !== storageKey(key))));
  } catch (error) {
    console.warn("Could not remove cached Fetcha data from device storage.", error);
  }
}

function persistEntry(key: string, entry: CachedResponse) {
  if (entry.body.length > PERSISTED_BODY_LIMIT) {
    console.warn("Fetcha data is too large to persist in the local read cache.");
    return;
  }
  try {
    const storage = window.localStorage;
    const itemKey = storageKey(key);
    const storedIndex = JSON.parse(storage.getItem(PERSIST_INDEX_KEY) ?? "[]") as unknown;
    const index = Array.isArray(storedIndex)
      ? storedIndex.filter((item): item is string => typeof item === "string" && storage.getItem(item) !== null)
      : [];
    const serialized = JSON.stringify(entry);
    const nextIndex = [...index.filter((item) => item !== itemKey), itemKey];
    let totalLength = nextIndex.reduce((total, item) => total + (item === itemKey ? 0 : storage.getItem(item)?.length ?? 0), 0);
    while (nextIndex.length > PERSISTED_ENTRY_LIMIT || totalLength + serialized.length > PERSISTED_STORAGE_LIMIT) {
      const oldestKey = nextIndex.find((item) => item !== itemKey);
      if (!oldestKey) return;
      nextIndex.splice(nextIndex.indexOf(oldestKey), 1);
      totalLength -= storage.getItem(oldestKey)?.length ?? 0;
      storage.removeItem(oldestKey);
    }
    storage.setItem(itemKey, serialized);
    storage.setItem(PERSIST_INDEX_KEY, JSON.stringify(nextIndex));
  } catch (error) {
    console.warn("Could not persist cached Fetcha data to device storage.", error);
  }
}

function getEntry(key: string, persist: boolean) {
  const inMemory = responses.get(key);
  if (inMemory) return inMemory;
  if (!persist || typeof window === "undefined") return null;
  const stored = readPersistedEntry(key);
  if (stored) responses.set(key, stored);
  return stored;
}

function notifyListeners(url: string, scope?: string) {
  for (const listener of listeners) {
    try {
      listener(url, scope);
    } catch (error) {
      console.error("A Fetcha data-cache listener failed.", error);
    }
  }
}

export function subscribeClientReadCache(listener: CacheListener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function peekCachedJson<T>(url: string, policy: CachePolicy = DEFAULT_POLICY): T | null {
  const key = scopedKey(url, policy);
  const entry = getEntry(key, policy.persist === true);
  const maxAgeMs = policy.maxAgeMs ?? DEFAULT_POLICY.maxAgeMs;
  const staleWhileRevalidateMs = policy.staleWhileRevalidateMs ?? DEFAULT_POLICY.staleWhileRevalidateMs;
  if (!entry || Date.now() - entry.savedAt > maxAgeMs + staleWhileRevalidateMs) {
    if (entry) {
      responses.delete(key);
      if (policy.persist) removePersistedEntry(key);
    }
    return null;
  }
  try {
    return JSON.parse(entry.body) as T;
  } catch {
    return null;
  }
}

export function clearClientReadCache(options: { preservePublic?: boolean } = {}) {
  cacheEpoch += 1;
  const publicEntries = options.preservePublic
    ? [...responses.entries()].filter(([key]) => key.startsWith("public\u0000"))
    : [];
  responses.clear();
  for (const [key, entry] of publicEntries) responses.set(key, entry);
  inFlight.clear();
  if (typeof window !== "undefined") {
    try {
      const retainedKeys: string[] = [];
      for (let index = window.localStorage.length - 1; index >= 0; index -= 1) {
        const key = window.localStorage.key(index);
        if (!key?.startsWith(PERSIST_PREFIX) || key === PERSIST_INDEX_KEY) continue;
        let isPublic = false;
        if (options.preservePublic) {
          try {
            isPublic = decodeURIComponent(key.slice(PERSIST_PREFIX.length)).startsWith("public\u0000");
          } catch {
            isPublic = false;
          }
        }
        if (isPublic) retainedKeys.push(key);
        else window.localStorage.removeItem(key);
      }
      if (options.preservePublic) window.localStorage.setItem(PERSIST_INDEX_KEY, JSON.stringify(retainedKeys.reverse()));
      else window.localStorage.removeItem(PERSIST_INDEX_KEY);
    } catch (error) {
      console.warn("Could not clear cached Fetcha data from device storage.", error);
    }
  }
  clearCustomerOrderSnapshots();
}

async function refresh(
  cacheKey: string,
  url: string,
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  policy: CachePolicy,
  revalidate = false,
): Promise<Response> {
  const pending = inFlight.get(cacheKey);
  if (pending) return pending.then((response) => response.clone());
  const epoch = cacheEpoch;
  const requestCache: RequestCache = policy.browserCache === true
    ? (revalidate ? "reload" : "default")
    : "no-store";
  const requestInit = revalidate && init?.signal ? { ...init, signal: undefined } : init;
  const request = fetch(input, { ...requestInit, cache: requestCache }).then(async (response) => {
    const body = await response.clone().text();
    const cacheControl = response.headers.get("cache-control") ?? "";
    const isJson = response.headers.get("content-type")?.includes("application/json") === true;
    const allowsResponse = !/\bno-store\b/i.test(cacheControl) || policy.cacheNoStore === true;
    if (epoch === cacheEpoch && response.ok && isJson && allowsResponse) {
      const entry = {
        body,
        headers: [...response.headers.entries()],
        status: response.status,
        statusText: response.statusText,
        savedAt: Date.now(),
      };
      responses.set(cacheKey, entry);
      if (policy.persist && typeof window !== "undefined") persistEntry(cacheKey, entry);
      notifyListeners(url, policy.scope);
    } else if (epoch === cacheEpoch && response.ok) {
      responses.delete(cacheKey);
      if (policy.persist && typeof window !== "undefined") removePersistedEntry(cacheKey);
    }
    return response;
  }).finally(() => {
    if (inFlight.get(cacheKey) === request) inFlight.delete(cacheKey);
  });
  inFlight.set(cacheKey, request);
  return request.then((response) => response.clone());
}

export async function cachedFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
  policy: CachePolicy = DEFAULT_POLICY,
): Promise<Response> {
  const method = init?.method ?? (input instanceof Request ? input.method : "GET");
  if (method.toUpperCase() !== "GET" || (init?.cache === "no-store" && policy.cacheNoStore !== true)) {
    return fetch(input, init);
  }

  const url = keyFor(input);
  const cacheKey = scopedKey(url, policy);
  const entry = getEntry(cacheKey, policy.persist === true);
  const age = entry ? Date.now() - entry.savedAt : Number.POSITIVE_INFINITY;
  const maxAgeMs = policy.maxAgeMs ?? DEFAULT_POLICY.maxAgeMs;
  const staleWhileRevalidateMs = policy.staleWhileRevalidateMs ?? DEFAULT_POLICY.staleWhileRevalidateMs;
  if (entry && age <= maxAgeMs) return responseFromCache(entry);
  if (entry && age <= maxAgeMs + staleWhileRevalidateMs) {
    void refresh(cacheKey, url, input, init, policy, true)
      .catch((error: unknown) => console.error("Background data refresh failed.", error));
    return responseFromCache(entry);
  }
  return refresh(cacheKey, url, input, init, policy);
}

export function refreshCachedFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
  policy: CachePolicy = DEFAULT_POLICY,
): Promise<Response> {
  const method = init?.method ?? (input instanceof Request ? input.method : "GET");
  if (method.toUpperCase() !== "GET" || (init?.cache === "no-store" && policy.cacheNoStore !== true)) {
    return fetch(input, init);
  }
  const url = keyFor(input);
  return refresh(scopedKey(url, policy), url, input, init, policy, true);
}
