import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { sendManualDriverOnboarding } from "@/lib/manual-driver-onboarding";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Id = z.string().uuid();

export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    await requireRole("admin");
    const { id } = await context.params;
    const driverId = Id.parse(id);
    const admin = supabaseAdmin();
    const { data: driver, error: driverError } = await admin.from("driver_profiles")
      .select("user_id,display_name").eq("user_id", driverId).eq("manually_onboarded", true).maybeSingle();
    if (driverError) throw driverError;
    if (!driver) throw new HttpError(404, "Manually onboarded driver not found.");
    const { data: profile, error: profileError } = await admin.from("profiles")
      .select("phone_e164").eq("id", driver.user_id).maybeSingle();
    if (profileError) throw profileError;
    if (!profile?.phone_e164) throw new HttpError(409, "This driver has no WhatsApp number on their account.");
    await sendManualDriverOnboarding(profile.phone_e164, driver.display_name);
    return Response.json({ welcomeSent: true });
  } catch (error) { return toResponse(error); }
}
