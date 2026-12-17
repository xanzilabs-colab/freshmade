import "server-only";
import { HttpError } from "@/lib/errors";
import { haversineM } from "@/lib/geo";

type Point = { lat: number; lng: number };
type Destination = Point & { id: string };
export type DrivingRouteInfo = { distanceKm: number; durationMinutes: number };
type CachedRoute = { expiresAt: number; value: DrivingRouteInfo };
const cacheTtlMs = 5 * 60_000;
const cacheLimit = 500;
const routeCache = new Map<string, CachedRoute>();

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

  const estimate = bufferedEstimate(origin, destination);
  remember(key, estimate);
  return estimate;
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
