import "server-only";

const cache = new Map<string, { expiresAt: number; value: unknown }>();
let lastRequestAt = 0;
let requestQueue: Promise<void> = Promise.resolve();
const cacheLimit = 1_000;

async function waitForNominatimSlot(signal: AbortSignal) {
  if (signal.aborted) throw new Error("Nominatim request was cancelled.");
  let release!: () => void;
  const previous = requestQueue;
  requestQueue = new Promise<void>((resolve) => { release = resolve; });
  await previous;
  try {
    const wait = Math.max(0, 1_000 - (Date.now() - lastRequestAt));
    if (wait) await new Promise<void>((resolve, reject) => {
      const onAbort = () => {
        clearTimeout(timeout);
        reject(new Error("Nominatim request was cancelled."));
      };
      const timeout = setTimeout(() => {
        signal.removeEventListener("abort", onAbort);
        resolve();
      }, wait);
      signal.addEventListener("abort", onAbort, { once: true });
    });
    if (signal.aborted) throw new Error("Nominatim request was cancelled.");
    lastRequestAt = Date.now();
  } finally {
    release();
  }
}

function getCached(key: string) {
  const entry = cache.get(key);
  if (!entry || entry.expiresAt <= Date.now()) {
    if (entry) cache.delete(key);
    return undefined;
  }
  return entry.value;
}

function setCached(key: string, value: unknown) {
  while (cache.size >= cacheLimit) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey === undefined) break;
    cache.delete(oldestKey);
  }
  cache.set(key, { value, expiresAt: Date.now() + 30 * 60_000 });
}

async function fetchNominatim(path: "search" | "reverse", params: URLSearchParams, signal: AbortSignal) {
  const url = new URL(path, "https://nominatim.openstreetmap.org/");
  params.forEach((value, key) => url.searchParams.set(key, value));
  const key = `${path}:${url.searchParams.toString()}`;
  const cached = getCached(key);
  if (cached !== undefined) return cached;

  await waitForNominatimSlot(signal);
  const response = await fetch(url, {
    signal,
    headers: {
      Accept: "application/json",
      "User-Agent": "FreshMade Marketplace address search",
      ...(process.env.NEXT_PUBLIC_APP_URL ? { Referer: process.env.NEXT_PUBLIC_APP_URL } : {}),
    },
  });
  if (!response.ok) throw new Error(`Nominatim returned HTTP ${response.status}.`);
  const value: unknown = await response.json();
  setCached(key, value);
  return value;
}

export function searchNominatim(query: string, signal: AbortSignal) {
  return fetchNominatim("search", new URLSearchParams({
    q: query,
    format: "jsonv2",
    addressdetails: "1",
    countrycodes: "za",
    limit: "6",
    "accept-language": "en-ZA",
  }), signal);
}

export function reverseNominatim(lat: number, lng: number, signal: AbortSignal) {
  return fetchNominatim("reverse", new URLSearchParams({
    lat: String(lat),
    lon: String(lng),
    format: "jsonv2",
    addressdetails: "1",
    "accept-language": "en-ZA",
  }), signal);
}
