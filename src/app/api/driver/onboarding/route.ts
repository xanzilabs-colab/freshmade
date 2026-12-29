import { requireRole } from "@/lib/auth";
import { toResponse } from "@/lib/errors";
import { getDriverOnboardingStatus } from "@/lib/driver-onboarding";
import { publicAppUrl } from "@/lib/public-app-url";
import { supabaseAdmin } from "@/lib/supabase/admin";

export async function GET() {
  try {
    const user = await requireRole("driver");
    const status = await getDriverOnboardingStatus(user.id);
    if (!status) return Response.json({ manuallyOnboarded: false, complete: true, checklist: null });
    const { data: profile, error } = await supabaseAdmin().from("profiles")
      .select("phone_e164").eq("id", user.id).single();
    if (error) throw error;
    return Response.json({
      ...status,
      phone: profile.phone_e164,
      email: user.email ?? null,
      termsUrl: publicAppUrl("/#/terms"),
      privacyUrl: publicAppUrl("/#/privacy/riders"),
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return toResponse(error); }
}
