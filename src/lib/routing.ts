import "server-only";
import { z } from "zod";
import { HttpError } from "@/lib/errors";
import { haversineM } from "@/lib/geo";

type Point = { lat: number; lng: number };
type Destination = Point & { id: string };
export type DrivingRouteInfo = { distanceKm: number; durationMinutes: number };
type CachedRoute = { expiresAt: number; value: DrivingRouteInfo };
const cacheTtlMs = 5 * 60_000;
const cacheLimit = 500;
const routeCache = new Map<string, CachedRoute>();
const routeResponse = z.object({
  routes: z.array(z.object({
    distanceMeters: z.number().nonnegative(),
    duration: z.string().regex(/^\d+(?:\.\d+)?s$/),
  })),
});

let missingKeyWarningShown = false;
let providerFailureWarningShown = false;

function cacheKey(origin: Point, destination: Point) {
  return `${origin.lat.toFixed(5)},${origin.lng.toFixed(5)}:${destination.lat.toFixed(5)},${destination.lng.toFixed(5)}`;
}

function validatePoint(point: Point) {
  if (!Number.isFinite(point.lat) || Math.abs(point.lat) > 90 || !Number.isFinite(point.lng) || Math.abs(point.lng) > 180) {
    throw new HttpError(400, "A delivery location contains invalid coordinates.", "invalid_coordinates");
  }
}

function remember(key: string, value: DrivingRouteInfo) {
  const now = Date.now();
  for (const [cacheKey, entry] of routeCache) {
    if (entry.expiresAt <= now) routeCache.delete(cacheKey);
  }
  while (routeCache.size >= cacheLimit) {
    const oldestKey = routeCache.keys().next().value;
    if (oldestKey === undefined) break;
    routeCache.delete(oldestKey);
  }
  routeCache.set(key, { value, expiresAt: now + cacheTtlMs });
}

function bufferedEstimate(origin: Point, destination: Point): DrivingRouteInfo {
  const distanceKm = haversineM(origin, destination) * 1.3 / 1_000;
  return { distanceKm, durationMinutes: Math.round(distanceKm / 35 * 60) };
}

export async function getDrivingRouteInfo(originLat: number, originLng: number, destLat: number, destLng: number): Promise<DrivingRouteInfo> {
  const origin = { lat: originLat, lng: originLng };
  const destination = { lat: destLat, lng: destLng };
  validatePoint(origin);
  validatePoint(destination);
  const key = cacheKey(origin, destination);
  const cached = routeCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.value;

  const apiKey = process.env.GOOGLE_MAPS_SERVER_API_KEY?.trim();
  if (!apiKey) {
    if (!missingKeyWarningShown) {
      console.warn("Google Maps server API key is missing; delivery distances are using a buffered straight-line estimate.");
      missingKeyWarningShown = true;
    }
    const estimate = bufferedEstimate(origin, destination);
    remember(key, estimate);
    return estimate;
  }

  try {
    const response = await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
      method: "POST",
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": apiKey,
        "X-Goog-FieldMask": "routes.distanceMeters,routes.duration",
      },
      body: JSON.stringify({
        origin: { location: { latLng: { latitude: origin.lat, longitude: origin.lng } } },
        destination: { location: { latLng: { latitude: destination.lat, longitude: destination.lng } } },
        travelMode: "DRIVE",
        regionCode: "ZA",
        units: "METRIC",
      }),
    });
    if (!response.ok) throw new Error("Google Routes returned an unsuccessful response.");
    const parsed = routeResponse.safeParse(await response.json() as unknown);
    const route = parsed.success ? parsed.data.routes[0] : undefined;
    if (!route) throw new Error("Google Routes returned no route summary.");
    const durationSeconds = Number(route.duration.slice(0, -1));
    const result = { distanceKm: route.distanceMeters / 1_000, durationMinutes: Math.round(durationSeconds / 60) };
    remember(key, result);
    return result;
  } catch {
    if (!providerFailureWarningShown) {
      console.warn("Google Routes is unavailable; delivery distances are using a buffered straight-line estimate.");
      providerFailureWarningShown = true;
    }
    const estimate = bufferedEstimate(origin, destination);
    remember(key, estimate);
    return estimate;
  }
}

export async function drivingDistances(origin: Point, destinations: Destination[]): Promise<Record<string, number | null>> {
  if (!destinations.length) return {};
  validatePoint(origin);
  const results = await Promise.all(destinations.map(async ({ id, lat, lng }) => {
    const route = await getDrivingRouteInfo(origin.lat, origin.lng, lat, lng);
    return [id, route.distanceKm * 1_000] as const;
  }));
  return Object.fromEntries(results);
}
