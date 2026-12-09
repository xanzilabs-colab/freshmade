import { z } from "zod";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServer } from "@/lib/supabase/server";
import { getVapidConfig, isSupportedPushEndpoint } from "@/lib/vapid";

const Subscription = z.object({
  endpoint: z.string().url().max(2048).refine(isSupportedPushEndpoint),
  keys: z.object({ p256dh: z.string().min(1), auth: z.string().min(1) }),
});

export async function GET() {
  const { publicKey, configured } = getVapidConfig();
  return Response.json(
    { publicKey: configured ? publicKey : null, configured },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: Request) {
  if (!getVapidConfig().configured) return Response.json({ error: "Push notifications are not configured on the server." }, { status: 503 });
  const supabase = await supabaseServer();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return Response.json({ error: "Sign in to enable notifications." }, { status: 401 });
  const parsed = Subscription.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid push subscription." }, { status: 400 });
  const { error } = await supabaseAdmin().from("push_subscriptions").upsert({
    user_id: user.id,
    kind: "webpush",
    endpoint: parsed.data.endpoint,
    keys: parsed.data.keys,
    user_agent: request.headers.get("user-agent"),
  }, { onConflict: "user_id,endpoint" });
  if (error) return Response.json({ error: "Could not save notification settings." }, { status: 500 });
  return Response.json({ ok: true });
}

export async function DELETE(request: Request) {
  const supabase = await supabaseServer();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return Response.json({ error: "Sign in to update notifications." }, { status: 401 });
  const parsed = z.object({ endpoint: z.string().url().max(2048) }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid push endpoint." }, { status: 400 });
  const { error } = await supabaseAdmin().from("push_subscriptions").delete()
    .eq("user_id", user.id).eq("endpoint", parsed.data.endpoint);
  if (error) return Response.json({ error: "Could not remove notification settings." }, { status: 500 });
  return Response.json({ ok: true });
}
