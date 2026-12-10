import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Id = z.string().uuid();
const Input = z.object({
  decision: z.enum(["approve", "reject"]),
  note: z.string().trim().max(500).optional(),
  isLivestockCourier: z.boolean().default(false),
});

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const adminUser = await requireRole("admin");
    const { id } = await context.params;
    const applicationId = Id.parse(id);
    const input = Input.parse(await request.json());
    const { error } = await supabaseAdmin().rpc("review_driver_application", {
      p_application_id: applicationId,
      p_admin_id: adminUser.id,
      p_decision: input.decision,
      p_admin_note: input.note ?? null,
      p_is_livestock_courier: input.isLivestockCourier,
    });
    if (error?.code === "P0002") throw new HttpError(404, "Driver application not found.");
    if (error?.code === "55000") throw new HttpError(409, "This application is no longer pending or the applicant is no longer eligible.");
    if (error?.code === "23505") throw new HttpError(409, "The applicant’s WhatsApp number is already linked to another account.");
    if (error) throw error;
    return Response.json({ status: input.decision === "approve" ? "approved" : "rejected" });
  } catch (error) {
    return toResponse(error);
  }
}
