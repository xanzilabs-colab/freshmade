import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { normalizePhone } from "@/lib/phone";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Id = z.string().uuid();
const Input = z.object({
  firstName: z.string().trim().min(1).max(60),
  lastName: z.string().trim().min(1).max(60),
  address: z.string().trim().min(5).max(300),
  phone: z.string().min(5).max(30),
  vehicleType: z.enum(["car", "motorcycle", "bike", "van"]),
});

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireRole("admin");
    const { id } = await context.params;
    const driverId = Id.parse(id);
    const input = Input.parse(await request.json());
    const phone = normalizePhone(input.phone);
    if (!phone) throw new HttpError(400, "Enter a valid South African WhatsApp number.");
    const { error } = await supabaseAdmin().rpc("update_manual_driver_details", {
      p_driver_id: driverId,
      p_actor_id: actor.id,
      p_full_name: `${input.firstName} ${input.lastName}`.trim(),
      p_phone_e164: phone,
      p_home_address: input.address.trim(),
      p_vehicle_type: input.vehicleType,
    });
    if (error?.code === "23505") throw new HttpError(409, "This WhatsApp number is already linked to another Fetcha account.");
    if (error?.message.includes("manual_driver_not_found")) throw new HttpError(404, "Manually onboarded driver not found.");
    if (error) throw error;
    return Response.json({ updated: true });
  } catch (error) { return toResponse(error); }
}
