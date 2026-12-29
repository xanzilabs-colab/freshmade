import "server-only";
import { HttpError } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const DRIVER_TERMS_VERSION = "driver-terms-2027-02-01";
export const DRIVER_PRIVACY_VERSION = "driver-privacy-2027-02-01";

export async function getDriverOnboardingStatus(driverId: string) {
  const admin = supabaseAdmin();
  const { data: profile, error: profileError } = await admin.from("driver_profiles")
    .select("manually_onboarded").eq("user_id", driverId).single();
  if (profileError) throw profileError;
  if (!profile.manually_onboarded) return null;

  const [
    { data: bank, error: bankError },
    { data: documents, error: documentsError },
    { data: acceptance, error: acceptanceError },
  ] = await Promise.all([
    admin.from("driver_private")
      .select("bank_name,account_type,account_holder,account_number_enc,branch_code")
      .eq("driver_id", driverId).maybeSingle(),
    admin.from("driver_onboarding_documents").select("id_doc_path,driver_license_path").eq("driver_id", driverId).maybeSingle(),
    admin.from("driver_legal_acceptances").select("selfie_path,accepted_at")
      .eq("driver_id", driverId).eq("terms_version", DRIVER_TERMS_VERSION)
      .eq("privacy_version", DRIVER_PRIVACY_VERSION).maybeSingle(),
  ]);
  const queryError = bankError ?? documentsError ?? acceptanceError;
  if (queryError) throw queryError;

  const checklist = {
    bank: Boolean(bank?.bank_name && bank.account_type && bank.account_holder && bank.account_number_enc && bank.branch_code),
    idDocument: Boolean(documents?.id_doc_path),
    driverLicense: Boolean(documents?.driver_license_path),
    agreements: Boolean(acceptance?.accepted_at),
    selfie: Boolean(acceptance?.selfie_path),
  };
  return {
    manuallyOnboarded: true,
    checklist,
    complete: Object.values(checklist).every(Boolean),
  };
}

export async function requireDriverOnboardingComplete(driverId: string) {
  const status = await getDriverOnboardingStatus(driverId);
  if (status && !status.complete) {
    throw new HttpError(403, "Complete your driver onboarding checklist before using the driver portal.");
  }
}
