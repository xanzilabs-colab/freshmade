import "server-only";
import { z } from "zod";
import { HttpError } from "@/lib/errors";

type Point = { lat: number; lng: number };
type Destination = Point & { id: string };
type CachedDistances = { expiresAt: number; values: Record<string, number | null> };

const endpoint = "https://router.project-osrm.org";
const cacheTtlMs = 5 * 60_000;
const cacheLimit = 500;
const distanceCache = new Map<string, CachedDistances>();
const tableResponse = z.object({
  code: z.string(),
  distances: z.array(z.array(z.number().nonnegative().nullable())),
});

function cacheKey(origin: Point, destinations: Destination[]) {
  return JSON.stringify([origin.lat, origin.lng, destinations.map(({ id, lat, lng }) => [id, lat, lng])]);
}

export async function drivingDistances(origin: Point, destinations: Destination[]): Promise<Record<string, number | null>> {
  if (!destinations.length) return {};
  const key = cacheKey(origin, destinations);
  const cached = distanceCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.values;
  if (cached) distanceCache.delete(key);

  const points = [origin, ...destinations];
  const coordinates = points.map(({ lat, lng }) => `${lng},${lat}`).join(";");
  const url = new URL(`/table/v1/driving/${coordinates}`, endpoint);
  url.searchParams.set("sources", destinations.map((_, index) => String(index + 1)).join(";"));
  url.searchParams.set("destinations", "0");
  url.searchParams.set("annotations", "distance");

  let response: Response;
  try {
    response = await fetch(url, {
      cache: "no-store",
      headers: {
        "User-Agent": "Freshamade Marketplace (delivery routing)",
        ...(process.env.NEXT_PUBLIC_APP_URL ? { Referer: process.env.NEXT_PUBLIC_APP_URL } : {}),
      },
      signal: AbortSignal.timeout(8_000),
    });
  } catch {
    throw new HttpError(503, "Driving-distance service is temporarily unavailable. Please try again.", "routing_unavailable");
  }
  if (!response.ok) {
    throw new HttpError(503, "Driving-distance service is temporarily unavailable. Please try again.", "routing_unavailable");
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new HttpError(503, "Driving-distance service returned an invalid response.", "routing_unavailable");
  }
  const parsed = tableResponse.safeParse(payload);
  if (!parsed.success || parsed.data.code !== "Ok" || parsed.data.distances.length !== destinations.length || parsed.data.distances.some((row) => row.length !== 1)) {
    throw new HttpError(503, "Could not calculate a driving route for this delivery.", "routing_unavailable");
  }

  const values = Object.fromEntries(destinations.map(({ id }, index) => [id, parsed.data.distances[index][0]]));
  const now = Date.now();
  for (const [cacheEntry, value] of distanceCache) {
    if (value.expiresAt <= now) distanceCache.delete(cacheEntry);
  }
  while (distanceCache.size >= cacheLimit) {
    const oldestKey = distanceCache.keys().next().value;
    if (oldestKey === undefined) break;
    distanceCache.delete(oldestKey);
  }
  distanceCache.set(key, { values, expiresAt: now + cacheTtlMs });
  return values;
}
