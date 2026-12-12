import { NextResponse } from "next/server";
import { reverseNominatim } from "@/lib/nominatim";

function readNumber(value: string | null) {
  return value === null || value.trim() === "" ? NaN : Number(value);
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const lat = readNumber(searchParams.get("lat"));
  // The client sends "lon"; accept "lng" too.
  const lng = readNumber(searchParams.get("lon") ?? searchParams.get("lng"));
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    return NextResponse.json({ error: "Valid latitude and longitude are required." }, { status: 400 });
  }

  try {
    const value = await reverseNominatim(lat, lng, request.signal);
    return NextResponse.json(value, { headers: { "Cache-Control": "private, max-age=60" } });
  } catch {
    if (request.signal.aborted) return NextResponse.json({ error: "Address lookup was cancelled." }, { status: 499 });
    console.error("Nominatim reverse geocoding failed.");
    return NextResponse.json({ error: "OpenStreetMap address lookup is temporarily unavailable." }, { status: 502 });
  }
}