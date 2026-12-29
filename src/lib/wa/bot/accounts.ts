import "server-only";
import { HttpError } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { setWhatsAppNotificationPreference } from "@/lib/whatsapp-notification-preferences";

function customerAuthEmail(phone: string) {
  return `c${phone.replace(/\D/g, "")}@customers.freshamade.co.za`;
}

export async function ensureWhatsAppCustomer(phone: string, fullName: string) {
  const admin = supabaseAdmin();
  const { data: existing, error: existingError } = await admin.from("profiles")
    .select("id,role").eq("phone_e164", phone).maybeSingle();
  if (existingError) throw existingError;
  if (existing && existing.role !== "customer") {
    throw new HttpError(409, "This WhatsApp number is already linked to a different Fetcha account.");
  }

  let userId = existing?.id;
  let createdUserId: string | undefined;
  if (!userId) {
    const { data, error } = await admin.auth.admin.createUser({
      email: customerAuthEmail(phone),
      email_confirm: true,
      user_metadata: { full_name: fullName },
    });
    if (error) {
      if (error.message.toLowerCase().includes("already")) {
        throw new HttpError(409, "A Fetcha account already uses this WhatsApp number. Contact support to link it.");
      }
      throw error;
    }
    if (!data.user) throw new Error("Supabase did not return the new customer identity.");
    userId = data.user.id;
    createdUserId = userId;
  }

  const { error: profileError } = await admin.from("profiles").update({
    full_name: fullName,
    phone_e164: phone,
    phone_verified: true,
    is_guest: false,
  }).eq("id", userId);
  if (profileError) {
    if (createdUserId) {
      const { error: cleanupError } = await admin.auth.admin.deleteUser(createdUserId);
      if (cleanupError) console.error("Could not remove a partially created WhatsApp customer account.", cleanupError);
    }
    throw profileError;
  }

  const { data: account, error: authError } = await admin.auth.admin.getUserById(userId);
  if (authError) throw authError;
  if (account.user && !account.user.email) {
    const { error } = await admin.auth.admin.updateUserById(userId, {
      email: customerAuthEmail(phone),
      email_confirm: true,
    });
    if (error) throw error;
  }

  const { error: contactError } = await admin.from("wa_contacts").upsert(
    { phone_e164: phone, user_id: userId },
    { onConflict: "phone_e164" },
  );
  if (contactError) throw contactError;
  return userId;
}

export async function submitWhatsAppDriverApplication(
  phone: string,
  fullName: string,
  vehicleType: "car" | "motorcycle" | "bike",
) {
  const userId = await ensureWhatsAppCustomer(phone, fullName);
  await setWhatsAppNotificationPreference({
    userId,
    phone,
    phoneVerified: true,
    optedIn: true,
  });
  const admin = supabaseAdmin();
  const { data: existing, error: existingError } = await admin.from("driver_applications")
    .select("id,status").eq("user_id", userId).maybeSingle();
  if (existingError) throw existingError;
  if (existing?.status === "pending") return "pending" as const;
  if (existing?.status === "approved") return "approved" as const;

  const application = {
    user_id: userId,
    full_name: fullName,
    email: customerAuthEmail(phone),
    phone_e164: phone,
    vehicle_type: vehicleType,
    consent_accepted_at: new Date().toISOString(),
    status: "pending",
    admin_note: null,
    reviewed_by: null,
    reviewed_at: null,
  };
  const result = existing
    ? await admin.from("driver_applications").update(application).eq("id", existing.id)
    : await admin.from("driver_applications").insert(application);
  if (result.error?.code === "23505") throw new HttpError(409, "A Fetcha account or driver application already uses this WhatsApp number.");
  if (result.error) throw result.error;
  return "pending" as const;
}
