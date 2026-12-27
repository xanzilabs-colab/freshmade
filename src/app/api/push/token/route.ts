import { z } from "zod";
import { supabaseServer } from "@/lib/supabase/server";

const Token = z.object({ token: z.string().min(1).max(4096) });

async function authenticatedUser() {
  const supabase = await supabaseServer();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return { supabase, user: null };
  return { supabase, user };
}

export async function GET() {
  const { supabase, user } = await authenticatedUser();
  if (!user) return Response.json({ error: "Sign in to check push settings." }, { status: 401 });
  const { count, error } = await supabase.from("push_tokens").select("token", { count: "exact", head: true });
  if (error) {
    console.error("Could not check Firebase web push settings.", error);
    return Response.json({ error: "Could not check notification settings." }, { status: 500 });
  }
  return Response.json({ enabled: (count ?? 0) > 0 }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const { supabase, user } = await authenticatedUser();
  if (!user) return Response.json({ error: "Sign in to enable notifications." }, { status: 401 });
  const parsed = Token.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid Firebase push token." }, { status: 400 });
  const { error } = await supabase.from("push_tokens").upsert({
    token: parsed.data.token,
    user_id: user.id,
  }, { onConflict: "token" });
  if (error) {
    console.error("Could not save Firebase web push token.", { userId: user.id, error });
    return Response.json({ error: "Could not save notification settings." }, { status: 500 });
  }
  return Response.json({ saved: true });
}

export async function DELETE(request: Request) {
  const { supabase, user } = await authenticatedUser();
  if (!user) return Response.json({ error: "Sign in to disable notifications." }, { status: 401 });
  const parsed = Token.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid Firebase push token." }, { status: 400 });
  const { error } = await supabase.from("push_tokens").delete().eq("token", parsed.data.token);
  if (error) {
    console.error("Could not remove Firebase web push token.", { userId: user.id, error });
    return Response.json({ error: "Could not remove notification settings." }, { status: 500 });
  }
  return Response.json({ removed: true });
}
