import "server-only";
import { randomBytes } from "node:crypto";
import { HttpError } from "./errors";
import { uniqueVendorSlug } from "./slug";
import { requireRole } from "./auth";
import { requireGoogleAccount } from "./google-auth";
import { supabaseAdmin } from "./supabase/admin";
import { supabaseServer } from "./supabase/server";
import { verifyVendorSignupCode } from "./otp";

type VendorSignupInput = {
  phone: string;
  code: string;
  fullName: string;
  businessName: string;
  email?: string;
  privacyAccepted: true;
};

async function deleteCreatedUser(admin: ReturnType<typeof supabaseAdmin>, userId: string) {
  const { error } = await admin.auth.admin.deleteUser(userId);
  if (error) console.error("Could not remove incomplete vendor signup user.", error);
}

type VendorProvisionInput = Omit<VendorSignupInput, "code" | "phone"> & { phone: string | null };

async function provisionVendor(userId: string, input: VendorProvisionInput) {
  const admin = supabaseAdmin();
  let existingVendor: { id: string; owner_id: string | null; business_name: string; email: string | null } | null = null;
  let existingProfile: { id: string } | null = null;
  if (input.phone) {
    const [{ data: vendor, error: vendorLookupError }, { data: profile, error: profileLookupError }] = await Promise.all([
      admin.from("vendors").select("id,owner_id,business_name,email").eq("whatsapp_e164", input.phone).maybeSingle(),
      admin.from("profiles").select("id").eq("phone_e164", input.phone).maybeSingle(),
    ]);
    if (vendorLookupError) throw vendorLookupError;
    if (profileLookupError) throw profileLookupError;
    existingVendor = vendor;
    existingProfile = profile;
  }
  if (existingVendor?.owner_id) throw new HttpError(409, "This WhatsApp number already has a vendor account. Sign in instead.");
  if (existingProfile && existingProfile.id !== userId) throw new HttpError(409, "This WhatsApp number is already linked to another account. Contact support for help.");

  const privacyAcceptedAt = input.privacyAccepted ? new Date().toISOString() : null;
  let vendorId: string | null = null;
  let createdVendor = false;
  let claimedExistingVendor = false;
  try {
    if (existingVendor) {
      vendorId = existingVendor.id;
      const { error: privateError } = await admin.from("vendor_private").upsert({
        vendor_id: vendorId,
        privacy_accepted_at: privacyAcceptedAt,
      }, { onConflict: "vendor_id" });
      if (privateError) throw privateError;
      if (input.phone) {
        const { error: contactError } = await admin.from("wa_contacts").upsert({
          phone_e164: input.phone,
          user_id: userId,
          vendor_id: vendorId,
          opted_in: true,
        }, { onConflict: "phone_e164" });
        if (contactError) throw contactError;
      }

      const { data: claimed, error: claimError } = await admin.from("vendors").update({
        owner_id: userId,
        business_name: input.businessName,
        email: input.email || existingVendor.email,
      }).eq("id", vendorId).is("owner_id", null).select("id").maybeSingle();
      if (claimError) throw claimError;
      if (!claimed) throw new HttpError(409, "This business was linked to another account. Sign in or contact support.");
      claimedExistingVendor = true;
    } else {
      const slug = await uniqueVendorSlug(input.businessName);
      const { data: vendor, error: insertError } = await admin.from("vendors").insert({
        owner_id: userId,
        slug,
        business_name: input.businessName,
        whatsapp_e164: input.phone,
        email: input.email || null,
        status: "draft",
      }).select("id").single();
      if (insertError?.code === "23505") {
        throw new HttpError(409, input.phone
          ? "A vendor account already uses this WhatsApp number. Sign in instead."
          : "This account already has a vendor profile.");
      }
      if (insertError) throw insertError;
      vendorId = vendor.id;
      createdVendor = true;

      const { error: privateError } = await admin.from("vendor_private").upsert({
        vendor_id: vendorId,
        privacy_accepted_at: privacyAcceptedAt,
      }, { onConflict: "vendor_id" });
      if (privateError) throw privateError;
      if (input.phone) {
        const { error: contactError } = await admin.from("wa_contacts").upsert({
          phone_e164: input.phone,
          user_id: userId,
          vendor_id: vendorId,
          opted_in: true,
        }, { onConflict: "phone_e164" });
        if (contactError) throw contactError;
      }
    }

    const profileValues = {
      role: "vendor",
      full_name: input.fullName,
      is_guest: false,
      ...(input.phone ? { phone_e164: input.phone, phone_verified: true } : {}),
    };
    const { error: profileError } = await admin.from("profiles").update(profileValues).eq("id", userId);
    if (profileError?.code === "23505") throw new HttpError(409, "This WhatsApp number is already linked to another account. Contact support for help.");
    if (profileError) throw profileError;
  } catch (error) {
    if (createdVendor && vendorId) {
      const { error: rollbackError } = await admin.from("vendors").delete().eq("id", vendorId).eq("owner_id", userId);
      if (rollbackError) console.error("Could not remove incomplete vendor profile.", rollbackError);
    }
    if (claimedExistingVendor && vendorId) {
      const { error: rollbackError } = await admin.from("vendors").update({ owner_id: null }).eq("id", vendorId).eq("owner_id", userId);
      if (rollbackError) console.error("Could not restore the unclaimed vendor profile.", rollbackError);
    }
    throw error;
  }

  return vendorId;
}

export async function completeVendorSignup(input: VendorSignupInput) {
  const { phone } = await verifyVendorSignupCode(input.phone, input.code);
  const admin = supabaseAdmin();
  const loginEmail = `v${phone.replace(/\D/g, "")}@vendors.freshamade.co.za`;
  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email: loginEmail,
    password: randomBytes(32).toString("base64url"),
    email_confirm: true,
    user_metadata: { full_name: input.fullName },
  });
  if (createError) {
    if (createError.code === "email_exists" || createError.code === "user_already_exists") {
      throw new HttpError(409, "This WhatsApp number already has an account. Sign in instead.");
    }
    throw createError;
  }
  if (!created.user) throw new HttpError(500, "Could not create your vendor account.");
  const userId = created.user.id;
  let vendorId: string | null;
  try {
    vendorId = await provisionVendor(userId, { ...input, phone });
  } catch (error) {
    await deleteCreatedUser(admin, userId);
    throw error;
  }

  const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: "magiclink", email: loginEmail });
  if (linkError || !link.properties?.hashed_token) {
    console.error("Vendor account was created but a sign-in link could not be generated.", linkError);
    throw new HttpError(500, "Your account was created, but we could not sign you in. Use the sign-in tab and request a new WhatsApp code.");
  }
  const supabase = await supabaseServer();
  const { error: signInError } = await supabase.auth.verifyOtp({ token_hash: link.properties.hashed_token, type: "magiclink" });
  if (signInError) {
    console.error("Vendor account was created but automatic sign-in failed.", signInError);
    throw new HttpError(500, "Your account was created, but we could not sign you in. Use the sign-in tab and request a new WhatsApp code.");
  }
  return { vendorId, phone };
}

export async function completeGoogleVendorSignup(input: VendorSignupInput) {
  const user = await requireGoogleAccount();
  const admin = supabaseAdmin();
  const { data: profile, error } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (error) throw error;
  if (profile?.role !== "customer") throw new HttpError(409, "This account cannot be used to create a vendor profile.");

  const { phone } = await verifyVendorSignupCode(input.phone, input.code);
  const vendorId = await provisionVendor(user.id, { ...input, phone });
  return { vendorId, phone };
}

export async function completeVendorAccountSignup(input: Pick<VendorSignupInput, "fullName" | "businessName" | "privacyAccepted">) {
  const user = await requireRole("customer");
  if (!user.email || !user.email_confirmed_at) {
    throw new HttpError(403, "Confirm your email address before creating a vendor account.");
  }

  const admin = supabaseAdmin();
  const { data: existingVendor, error } = await admin.from("vendors").select("id").eq("owner_id", user.id).maybeSingle();
  if (error) throw error;
  if (existingVendor) throw new HttpError(409, "This account already has a vendor profile.");

  const vendorId = await provisionVendor(user.id, {
    ...input,
    email: user.email,
    phone: null,
  });
  return { vendorId };
}
