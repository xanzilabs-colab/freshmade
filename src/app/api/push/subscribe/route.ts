import { z } from "zod";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServer } from "@/lib/supabase/server";
import { getVapidConfig, isSupportedPushEndpoint } from "@/lib/vapid";
import { isFcmConfigured } from "@/lib/fcm";
import { isFirebaseWebPushConfigured } from "@/lib/firebase-web-config";

const Subscription = z.object({
  endpoint: z.string().url().max(2048).refine(isSupportedPushEndpoint),
  keys: z.object({ p256dh: z.string().min(1), auth: z.string().min(1) }),
});

export async function GET() {
  const { publicKey, configured } = getVapidConfig();
  return Response.json(
    {
      publicKey: configured ? publicKey : null,
      configured,
      nativePushConfigured: isFcmConfigured(),
      webFcmConfigured: isFirebaseWebPushConfigured(),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: Request) {
  const supabase = await supabaseServer();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return Response.json({ error: "Sign in to enable notifications." }, { status: 401 });

  const input = await request.json().catch(() => null);
  if (typeof input === "object" && input !== null && "kind" in input && input.kind === "fcm") {
    if (!isFcmConfigured()) return Response.json({ error: "Native push notifications are not configured on the server." }, { status: 503 });
    const parsedFcm = z.object({ kind: z.literal("fcm"), token: z.string().min(1).max(4096) }).safeParse(input);
    if (!parsedFcm.success) return Response.json({ error: "Invalid native push token." }, { status: 400 });
    const admin = supabaseAdmin();
    const { error: oldOwnersError } = await admin.from("push_subscriptions").delete()
      .eq("kind", "fcm").eq("endpoint", parsedFcm.data.token).neq("user_id", user.id);
    if (oldOwnersError) return Response.json({ error: "Could not update this device's notification account." }, { status: 500 });
    const { error } = await admin.from("push_subscriptions").upsert({
      user_id: user.id,
      kind: "fcm",
      endpoint: parsedFcm.data.token,
      keys: null,
      user_agent: request.headers.get("user-agent"),
    }, { onConflict: "user_id,endpoint" });
    if (error) return Response.json({ error: "Could not save native notification settings." }, { status: 500 });
    return Response.json({ ok: true });
  }

  if (!getVapidConfig().configured) return Response.json({ error: "Push notifications are not configured on the server." }, { status: 503 });
  const parsed = Subscription.safeParse(input);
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
  const parsed = z.object({ endpoint: z.string().min(1).max(4096) }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid push endpoint." }, { status: 400 });
  const { error } = await supabaseAdmin().from("push_subscriptions").delete()
    .eq("user_id", user.id).eq("endpoint", parsed.data.endpoint);
  if (error) return Response.json({ error: "Could not remove notification settings." }, { status: 500 });
  return Response.json({ ok: true });
}
