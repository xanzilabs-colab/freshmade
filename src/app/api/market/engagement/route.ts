import { NextResponse } from "next/server";
import { z } from "zod";
import { supabaseAdmin } from "@/lib/supabase/admin";

const EngagementPayload = z.object({
  sessionId: z.string().uuid(),
  events: z.array(z.object({
    entityType: z.enum(["product", "vendor"]),
    entityId: z.string().uuid(),
    eventType: z.enum(["view", "tap"]),
  }).strict()).min(1).max(100),
}).strict();

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "Origin is not allowed." }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  const parsed = EngagementPayload.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid listing engagement payload." }, { status: 400 });
  }

  const { data, error } = await supabaseAdmin().rpc("record_market_listing_engagement", {
    p_session_id: parsed.data.sessionId,
    p_events: parsed.data.events.map(({ entityType, entityId, eventType }) => ({
      entity_type: entityType,
      entity_id: entityId,
      event_type: eventType,
    })),
  });
  if (error) {
    console.error("Could not save marketplace listing engagement.", error);
    return NextResponse.json({ error: "Could not save listing engagement." }, { status: 500 });
  }

  return NextResponse.json({ recorded: data ?? 0 });
}
