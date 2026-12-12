import { NextResponse } from "next/server";
import { searchNominatim } from "@/lib/nominatim";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const query = searchParams.get("q")?.trim() ?? "";
  if (query.length < 2 || query.length > 200) return NextResponse.json({ error: "Enter an address between 2 and 200 characters." }, { status: 400 });

  try {
    const value = await searchNominatim(query, request.signal);
    return NextResponse.json(value, { headers: { "Cache-Control": "private, max-age=60" } });
  } catch {
    if (request.signal.aborted) return NextResponse.json({ error: "Address search was cancelled." }, { status: 499 });
    console.error("Nominatim address search failed.");
    return NextResponse.json({ error: "OpenStreetMap address search is temporarily unavailable." }, { status: 502 });
  }
}
