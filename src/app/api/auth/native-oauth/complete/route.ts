import { z } from "zod";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServer } from "@/lib/supabase/server";
import { getGoogleOAuthDestination } from "@/lib/supabase/google-oauth-destination";

const requestSchema = z.object({
  app: z.enum(["customer", "vendor", "driver"]).optional(),
  intent: z.enum(["sign_in", "link"]).optional(),
});

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) return Response.json({ error: "Invalid sign-in callback." }, { status: 400 });

  const supabase = await supabaseServer();
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) {
    return Response.json({ error: "Your sign-in session could not be restored. Please try again." }, { status: 401 });
  }

  const { data: profile, error: profileError } = await supabaseAdmin()
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();
  if (profileError || !profile) {
    console.error("Could not load the native sign-in account role.", profileError);
    return Response.json({ error: "Could not load your account. Please try signing in again." }, { status: 500 });
  }

  const app = parsed.data.app
    ?? (profile.role === "vendor" || profile.role === "driver" ? profile.role : "customer");
  const result = getGoogleOAuthDestination(app, profile.role, parsed.data.intent);
  if (result.kind === "disabled") {
    await supabase.auth.signOut();
    return Response.json({ error: "Admin accounts cannot sign in here." }, { status: 403 });
  }
  if (result.kind === "forbidden") {
    await supabase.auth.signOut();
    return Response.json({ error: "This account cannot sign in to this Fetcha app." }, { status: 403 });
  }

  return Response.json({ destination: result.destination }, {
    headers: { "Cache-Control": "no-store" },
  });
}
