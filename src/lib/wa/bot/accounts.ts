import "server-only";
import { randomUUID } from "node:crypto";
import { HttpError } from "@/lib/errors";
import { validateVendorPrivateDocument } from "@/lib/vendor-private-documents";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { setWhatsAppNotificationPreference } from "@/lib/whatsapp-notification-preferences";
import { zernioProvider } from "../zernio";
import type { WaIn } from "../types";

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
  userId: string,
  idDocumentPath: string,
  driverLicensePath: string,
) {
  if (!idDocumentPath.startsWith(`${userId}/driver-applications/id/`)
    || !driverLicensePath.startsWith(`${userId}/driver-applications/license/`)) {
    throw new HttpError(400, "Upload both your identity document and driver's licence to continue.");
  }
  await setWhatsAppNotificationPreference({
    userId,
    phone,
    phoneVerified: true,
    optedIn: true,
  });
  const admin = supabaseAdmin();
  const { data: existing, error: existingError } = await admin.from("driver_applications")
    .select("id,status,id_document_path,driver_license_path").eq("user_id", userId).maybeSingle();
  if (existingError) throw existingError;
  if (existing?.status === "approved") return "approved" as const;

  const application = {
    user_id: userId,
    application_source: "whatsapp",
    full_name: fullName,
    email: customerAuthEmail(phone),
    phone_e164: phone,
    vehicle_type: vehicleType,
    id_document_path: idDocumentPath,
    driver_license_path: driverLicensePath,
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
  const replacedPaths = [
    existing?.id_document_path && existing.id_document_path !== idDocumentPath ? existing.id_document_path : null,
    existing?.driver_license_path && existing.driver_license_path !== driverLicensePath ? existing.driver_license_path : null,
  ].filter((path): path is string => Boolean(path));
  if (replacedPaths.length) {
    const { error: removeError } = await admin.storage.from("vendor-private").remove(replacedPaths);
    if (removeError) console.error("Could not remove replaced WhatsApp driver application documents.", { userId, error: removeError });
  }
  return "pending" as const;
}

export async function saveWhatsAppDriverDocument(
  userId: string,
  kind: "id_document" | "driver_license",
  input: WaIn,
) {
  if ((input.kind !== "image" && input.kind !== "document") || !input.mediaUrl) {
    throw new HttpError(400, "Send the document as a photo or PDF attachment.");
  }
  const { buffer, mime: receivedMime } = await zernioProvider.downloadMedia(input);
  const mime = receivedMime.split(";")[0].trim().toLowerCase();
  const extension = validateVendorPrivateDocument("id_document", buffer, mime);
  const path = `${userId}/driver-applications/${kind === "id_document" ? "id" : "license"}/${randomUUID()}.${extension}`;
  const { error } = await supabaseAdmin().storage.from("vendor-private").upload(path, buffer, {
    contentType: mime,
    upsert: false,
  });
  if (error) throw error;
  return path;
}

export async function removeWhatsAppDriverDocuments(userId: string, paths: string[]) {
  const safePaths = paths.filter((path) =>
    path.startsWith(`${userId}/driver-applications/id/`) || path.startsWith(`${userId}/driver-applications/license/`),
  );
  if (!safePaths.length) return;
  const { error } = await supabaseAdmin().storage.from("vendor-private").remove(safePaths);
  if (error) throw error;
}
