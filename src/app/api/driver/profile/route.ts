import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { getDriverWallet } from "@/lib/driver-wallet";
import { getDriverOnboardingStatus, requireDriverOnboardingComplete } from "@/lib/driver-onboarding";

const Input = z.object({ is_on_duty: z.boolean() });
export async function GET() {
  try {
    const user = await requireRole("driver");
    const { data, error } = await supabaseAdmin().from("driver_profiles")
      .select("display_name,vehicle_type,is_on_duty,is_demo,is_livestock_courier,manually_onboarded")
      .eq("user_id", user.id).single();
    if (error) throw error;
    const wallet = await getDriverWallet(user.id, data.is_demo);
    const onboarding = data.manually_onboarded ? await getDriverOnboardingStatus(user.id) : null;
    return Response.json({ profile: { ...data, onboarding_complete: onboarding?.complete ?? true }, wallet });
  } catch (error) { return toResponse(error); }
}
export async function PATCH(request: Request) {
  try {
    const user = await requireRole("driver");
    const { is_on_duty } = Input.parse(await request.json());
    if (is_on_duty) await requireDriverOnboardingComplete(user.id);
    const { data, error } = await supabaseAdmin().from("driver_profiles").update({ is_on_duty }).eq("user_id", user.id).select("is_on_duty").single();
    if (error) throw error;
    return Response.json({ profile: data });
  } catch (error) { return toResponse(error); }
}
