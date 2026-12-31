import { z } from "zod";
import { requireGoogleAccount } from "@/lib/google-auth";
import { HttpError, toResponse } from "@/lib/errors";
import { verifyDriverSignupCode } from "@/lib/otp";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Input = z.object({
  fullName: z.string().trim().min(2).max(80),
  phone: z.string().min(5).max(30),
  code: z.string().regex(/^\d{6}$/),
  vehicleType: z.enum(["car", "motorcycle", "bike"]),
  consentAccepted: z.literal(true),
});

export async function GET() {
  try {
    const user = await requireGoogleAccount();
    const admin = supabaseAdmin();
    const { data: profile, error: profileError } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
    if (profileError) throw profileError;
    if (profile?.role !== "customer") throw new HttpError(409, "This account cannot submit a driver application.");
    const { data, error } = await admin.from("driver_applications").select("status").eq("user_id", user.id).maybeSingle();
    if (error) throw error;
    const fullName = user.user_metadata?.full_name;
    return Response.json({
      status: data?.status ?? null,
      fullName: typeof fullName === "string" ? fullName : "",
      email: user.email ?? "",
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireGoogleAccount();
    const input = Input.parse(await request.json());
    const admin = supabaseAdmin();
    const { data: profile, error: profileError } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
    if (profileError) throw profileError;
    if (profile?.role !== "customer") throw new HttpError(409, "This account cannot submit a driver application.");
    if (!user.email) throw new HttpError(400, "The Google account must have an email address.");

    const { phone } = await verifyDriverSignupCode(input.phone, input.code);
    const { data: phoneOwner, error: phoneOwnerError } = await admin.from("profiles").select("id").eq("phone_e164", phone).maybeSingle();
    if (phoneOwnerError) throw phoneOwnerError;
    if (phoneOwner && phoneOwner.id !== user.id) throw new HttpError(409, "This WhatsApp number is already linked to another account.");
    const { data: existing, error: existingError } = await admin.from("driver_applications")
      .select("id,status").eq("user_id", user.id).maybeSingle();
    if (existingError) throw existingError;
    if (existing?.status === "pending") throw new HttpError(409, "Your driver application is already being reviewed.");
    if (existing?.status === "approved") throw new HttpError(409, "This driver account has already been approved.");

    const application = {
      user_id: user.id,
      application_source: "web",
      full_name: input.fullName,
      email: user.email,
      phone_e164: phone,
      vehicle_type: input.vehicleType,
      consent_accepted_at: new Date().toISOString(),
      status: "pending",
      admin_note: null,
      reviewed_by: null,
      reviewed_at: null,
    };
    const result = existing
      ? await admin.from("driver_applications").update(application).eq("id", existing.id).select("id").single()
      : await admin.from("driver_applications").insert(application).select("id").single();
    if (result.error?.code === "23505") throw new HttpError(409, "This WhatsApp number is already on an application.");
    if (result.error) throw result.error;
    return Response.json({ applicationId: result.data.id, status: "pending" }, { status: 201 });
  } catch (error) {
    return toResponse(error);
  }
}
