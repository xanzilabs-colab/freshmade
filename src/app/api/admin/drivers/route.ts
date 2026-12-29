import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { normalizePhone } from "@/lib/phone";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { DRIVER_PRIVACY_VERSION, DRIVER_TERMS_VERSION } from "@/lib/driver-onboarding";
import { sendLoginCode } from "@/lib/otp";
import { manualDriverAuthEmail, isManualDriverAuthEmail, manualDriverInputSchema } from "@/lib/manual-driver-auth";
import { sendManualDriverOnboarding } from "@/lib/manual-driver-onboarding";

export async function GET() {
  try {
    await requireRole("admin");
    const admin = supabaseAdmin();
    const { data: drivers, error } = await admin.from("driver_profiles")
      .select("user_id,display_name,vehicle_type,home_address,is_on_duty,manually_vetted_at")
      .eq("manually_onboarded", true).order("manually_vetted_at", { ascending: false });
    if (error) throw error;
    const ids = (drivers ?? []).map((driver) => driver.user_id);
    if (!ids.length) return Response.json({ drivers: [] }, { headers: { "Cache-Control": "private, no-store" } });
    const [
      { data: profiles, error: profilesError },
      { data: documents, error: documentsError },
      { data: privateDetails, error: privateError },
      { data: acceptances, error: acceptancesError },
    ] = await Promise.all([
      admin.from("profiles").select("id,phone_e164").in("id", ids),
      admin.from("driver_onboarding_documents").select("driver_id,id_doc_path,driver_license_path").in("driver_id", ids),
      admin.from("driver_private").select("driver_id,bank_name").in("driver_id", ids),
      admin.from("driver_legal_acceptances").select("driver_id,terms_version,privacy_version,accepted_at,selfie_path")
        .in("driver_id", ids).eq("terms_version", DRIVER_TERMS_VERSION)
        .eq("privacy_version", DRIVER_PRIVACY_VERSION).order("accepted_at", { ascending: false }),
    ]);
    const queryError = profilesError ?? documentsError ?? privateError ?? acceptancesError;
    if (queryError) throw queryError;
    const profileById = new Map((profiles ?? []).map((profile) => [profile.id, profile]));
    const documentById = new Map((documents ?? []).map((document) => [document.driver_id, document]));
    const privateById = new Map((privateDetails ?? []).map((details) => [details.driver_id, details]));
    const acceptanceById = new Map<string, NonNullable<typeof acceptances>[number]>();
    for (const acceptance of acceptances ?? []) {
      if (!acceptanceById.has(acceptance.driver_id)) acceptanceById.set(acceptance.driver_id, acceptance);
    }
    const result = await Promise.all((drivers ?? []).map(async (driver) => {
      const { data: authData, error: authError } = await admin.auth.admin.getUserById(driver.user_id);
      if (authError) throw authError;
      const acceptance = acceptanceById.get(driver.user_id);
      return {
        ...driver,
        phone: profileById.get(driver.user_id)?.phone_e164 ?? null,
        email: isManualDriverAuthEmail(authData.user?.email) ? null : authData.user?.email ?? null,
        checklist: {
          bank: Boolean(privateById.get(driver.user_id)?.bank_name),
          idDocument: Boolean(documentById.get(driver.user_id)?.id_doc_path),
          driverLicense: Boolean(documentById.get(driver.user_id)?.driver_license_path),
          agreements: Boolean(acceptance),
          selfie: Boolean(acceptance?.selfie_path),
        },
      };
    }));
    return Response.json({ drivers: result }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return toResponse(error); }
}

export async function POST(request: Request) {
  try {
    const actor = await requireRole("admin");
    const input = manualDriverInputSchema.parse(await request.json());
    const phone = normalizePhone(input.phone);
    if (!phone) throw new HttpError(400, "Enter a valid South African WhatsApp number.");
    const email = input.email.trim().toLowerCase();
    if (isManualDriverAuthEmail(email)) throw new HttpError(400, "That email address uses a reserved Fetcha sign-in domain.");
    const fullName = `${input.firstName} ${input.lastName}`.trim();
    const admin = supabaseAdmin();
    const { data: existingPhone, error: phoneError } = await admin.from("profiles")
      .select("id").eq("phone_e164", phone).maybeSingle();
    if (phoneError) throw phoneError;
    if (existingPhone) throw new HttpError(409, "This WhatsApp number is already linked to a Fetcha account.");

    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email: email || manualDriverAuthEmail(phone),
      ...(input.password ? { password: input.password } : {}),
      email_confirm: true,
      user_metadata: { full_name: fullName },
    });
    if (createError) {
      if (createError.message.toLowerCase().includes("already")) {
        throw new HttpError(409, "An account already uses this email address.");
      }
      throw createError;
    }
    const { error: registerError } = await admin.rpc("register_manual_driver", {
      p_driver_id: created.user.id,
      p_actor_id: actor.id,
      p_full_name: fullName,
      p_phone_e164: phone,
      p_home_address: input.address.trim(),
      p_vehicle_type: input.vehicleType,
    });
    if (registerError) {
      const { error: cleanupError } = await admin.auth.admin.deleteUser(created.user.id);
      if (cleanupError) console.error("Could not remove a partially created manual driver account.", cleanupError);
      if (registerError.message.includes("driver_account_not_available")) {
        throw new HttpError(409, "The new login could not be safely registered as a driver.");
      }
      if (registerError.code === "23505") throw new HttpError(409, "This WhatsApp number is already linked to a Fetcha account.");
      throw registerError;
    }
    const whatsapp = {
      codeSent: false,
      welcomeSent: false,
      issue: null as "code_delivery_failed" | "message_window_closed" | "welcome_template_unavailable" | "welcome_delivery_failed" | null,
    };
    try {
      await sendLoginCode(phone, "driver");
      whatsapp.codeSent = true;
    } catch (sendError) {
      whatsapp.issue = "code_delivery_failed";
      console.error("Manual driver account was created, but WhatsApp sign-in code delivery failed.", {
        driverId: created.user.id,
        error: sendError instanceof Error ? sendError.message : String(sendError),
      });
    }
    if (whatsapp.codeSent) {
      try {
        await sendManualDriverOnboarding(phone, fullName);
        whatsapp.welcomeSent = true;
      } catch (sendError) {
        if (sendError instanceof HttpError && sendError.code === "whatsapp_window_closed") {
          whatsapp.issue = "message_window_closed";
        } else if (sendError instanceof HttpError && sendError.code === "whatsapp_template_unavailable") {
          whatsapp.issue = "welcome_template_unavailable";
        } else {
          whatsapp.issue = "welcome_delivery_failed";
          console.error("Manual driver WhatsApp onboarding message could not be delivered.", {
            driverId: created.user.id,
            error: sendError instanceof Error ? sendError.message : String(sendError),
          });
        }
      }
    }
    return Response.json({ created: true, whatsapp }, { status: 201 });
  } catch (error) { return toResponse(error); }
}
