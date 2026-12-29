import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { notifyDriverApplicationDecision } from "@/lib/driver-application-notifications";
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
    const admin = supabaseAdmin();
    const { data: application, error: applicationError } = await admin.from("driver_applications")
      .select("id,full_name,phone_e164,status,application_source,id_document_path,driver_license_path")
      .eq("id", applicationId).maybeSingle();
    if (applicationError) throw applicationError;
    if (!application) throw new HttpError(404, "Driver application not found.");
    if (input.decision === "approve" && application.application_source === "whatsapp"
      && (!application.id_document_path || !application.driver_license_path)) {
      throw new HttpError(409, "This WhatsApp application cannot be approved until the ID and driver's licence are uploaded.");
    }
    const { error } = await admin.rpc("review_driver_application", {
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
    const notificationWarnings = await notifyDriverApplicationDecision(
      application.phone_e164,
      application.full_name,
      input.decision,
    );
    return Response.json({
      status: input.decision === "approve" ? "approved" : "rejected",
      notificationWarnings,
    });
  } catch (error) {
    return toResponse(error);
  }
}

export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    await requireRole("admin");
    const { id } = await context.params;
    const applicationId = Id.parse(id);
    const { data: application, error } = await supabaseAdmin().from("driver_applications")
      .select("full_name,phone_e164,status").eq("id", applicationId).maybeSingle();
    if (error) throw error;
    if (!application) throw new HttpError(404, "Driver application not found.");
    if (application.status === "pending") {
      throw new HttpError(409, "Review this application before sending a decision update.");
    }
    const notificationWarnings = await notifyDriverApplicationDecision(
      application.phone_e164,
      application.full_name,
      application.status === "approved" ? "approve" : "reject",
    );
    return Response.json({ notificationWarnings });
  } catch (error) {
    return toResponse(error);
  }
}
