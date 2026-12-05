import { z } from "zod";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServer } from "@/lib/supabase/server";

const Subscription = z.object({
  endpoint: z.string().url().max(2048),
  keys: z.object({ p256dh: z.string().min(1), auth: z.string().min(1) }),
});

export async function GET() {
  return Response.json({ publicKey: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? null });
}

export async function POST(request: Request) {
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
