import { NextResponse } from "next/server";
import { googleReverseGeocode } from "@/lib/google-geocoding";

const SOUTH_AFRICA = { minLat: -35, maxLat: -22, minLng: 16.3, maxLng: 33 };
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT = 30;
const CACHE_TTL_MS = 5 * 60_000;
const rateCounts = new Map<string, { startedAt: number; count: number }>();
const cache = new Map<string, { expiresAt: number; value: Awaited<ReturnType<typeof googleReverseGeocode>> }>();

function readNumber(value: string | null) {
  return value === null || value.trim() === "" ? NaN : Number(value);
}

function clientIp(request: Request) {
  return request.headers.get("x-real-ip")
    ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    ?? "unknown";
}

function isRateLimited(ip: string, now: number) {
  if (rateCounts.size > 5_000) {
    for (const [key, entry] of rateCounts) {
      if (now - entry.startedAt >= RATE_WINDOW_MS) rateCounts.delete(key);
    }
  }
  const current = rateCounts.get(ip);
  if (!current || now - current.startedAt >= RATE_WINDOW_MS) {
    rateCounts.set(ip, { startedAt: now, count: 1 });
    return false;
  }
  current.count += 1;
  return current.count > RATE_LIMIT;
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const lat = readNumber(searchParams.get("lat"));
  const lng = readNumber(searchParams.get("lng"));
  const accuracyValue = searchParams.get("accuracy");
  const accuracy = accuracyValue === null ? undefined : readNumber(accuracyValue);
  if (!Number.isFinite(lat) || lat < SOUTH_AFRICA.minLat || lat > SOUTH_AFRICA.maxLat
    || !Number.isFinite(lng) || lng < SOUTH_AFRICA.minLng || lng > SOUTH_AFRICA.maxLng
    || (accuracy !== undefined && (!Number.isFinite(accuracy) || accuracy < 0 || accuracy > 100_000))) {
    return NextResponse.json({ error: "Valid South African coordinates and GPS accuracy are required." }, { status: 400 });
  }

  const now = Date.now();
  const ip = clientIp(request);
  if (isRateLimited(ip, now)) {
    return NextResponse.json({ error: "Too many address lookups. Please wait a moment and try again." }, { status: 429 });
  }
  const cacheKey = `${lat.toFixed(5)},${lng.toFixed(5)}:${accuracy !== undefined && accuracy > 30 ? "area" : "street"}`;
  const cached = cache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    if (!cached.value) return NextResponse.json({ error: "No Google address result was found." }, { status: 404 });
    return NextResponse.json(cached.value, { headers: { "Cache-Control": "private, max-age=60" } });
  }

  try {
    const value = await googleReverseGeocode(lat, lng, accuracy);
    while (cache.size >= 1_000) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      cache.delete(oldest);
    }
    cache.set(cacheKey, { value, expiresAt: now + CACHE_TTL_MS });
    if (!value) return NextResponse.json({ error: "No Google address result was found." }, { status: 404 });
    return NextResponse.json(value, { headers: { "Cache-Control": "private, max-age=60" } });
  } catch (reason) {
    if (reason instanceof Error && reason.name === "TimeoutError") {
      return NextResponse.json({ error: "Google address lookup timed out." }, { status: 504 });
    }
    console.error("Google reverse geocoding failed.", reason instanceof Error ? reason.message : reason);
    return NextResponse.json({ error: "Google address lookup is temporarily unavailable." }, { status: 502 });
  }
}
