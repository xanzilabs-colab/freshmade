import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { getDriverWallet } from "@/lib/driver-wallet";

const Input = z.object({ is_on_duty: z.boolean() });
export async function GET() {
  try {
    const user = await requireRole("driver");
    const { data, error } = await supabaseAdmin().from("driver_profiles").select("display_name,vehicle_type,is_on_duty,is_demo,is_livestock_courier").eq("user_id", user.id).single();
    if (error) throw error;
    const wallet = await getDriverWallet(user.id, data.is_demo);
    return Response.json({ profile: data, wallet });
  } catch (error) { return toResponse(error); }
}
export async function PATCH(request: Request) {
  try {
    const user = await requireRole("driver");
    const { is_on_duty } = Input.parse(await request.json());
    const { data, error } = await supabaseAdmin().from("driver_profiles").update({ is_on_duty }).eq("user_id", user.id).select("is_on_duty").single();
    if (error) throw error;
    return Response.json({ profile: data });
  } catch (error) { return toResponse(error); }
}
