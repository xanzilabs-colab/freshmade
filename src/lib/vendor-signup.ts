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
  mainCategoryId: string;
  categoryIds?: string[];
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
  const { data: mainCategory, error: categoryError } = await admin.from("categories").select("id,slug")
    .eq("id", input.mainCategoryId).is("parent_id", null).eq("is_active", true).maybeSingle();
  if (categoryError) throw categoryError;
  if (!mainCategory) throw new HttpError(400, "Choose an active main shop category.");
  const selectedCategoryIds = [...new Set(input.categoryIds ?? [])];
  let subcategoryIds: string[] = [];
  if (selectedCategoryIds.length) {
    const { data: selectedCategories, error: subcategoryError } = await admin.from("categories")
      .select("id,parent_id,slug").in("id", selectedCategoryIds).eq("is_active", true);
    if (subcategoryError) throw subcategoryError;
    if (!selectedCategories?.length
      || selectedCategories.length !== selectedCategoryIds.length
      || selectedCategories.some((category) => category.parent_id !== mainCategory.id)) {
      throw new HttpError(400, "Choose valid subcategories for this shop.");
    }
    subcategoryIds = selectedCategories.map((category) => category.id);
  }
  if ((mainCategory.slug === "butchery" || mainCategory.slug === "butcheries") && subcategoryIds.length === 0) {
    throw new HttpError(400, "Choose at least one Butchery category.");
  }
  if (mainCategory.slug === "electronics-accessories" && subcategoryIds.length === 0) {
    throw new HttpError(400, "Choose at least one Electronics & Accessories category.");
  }

  let existingVendor: {
    id: string;
    owner_id: string | null;
    business_name: string;
    email: string | null;
    category_id: string | null;
    subscription_plan: "trial" | "daily" | "weekly";
    status: string;
  } | null = null;
  let existingProfile: { id: string } | null = null;
  let existingCategoryIds: string[] = [];
  if (input.phone) {
    const [{ data: vendor, error: vendorLookupError }, { data: profile, error: profileLookupError }] = await Promise.all([
      admin.from("vendors").select("id,owner_id,business_name,email,category_id,subscription_plan,status").eq("whatsapp_e164", input.phone).maybeSingle(),
      admin.from("profiles").select("id").eq("phone_e164", input.phone).maybeSingle(),
    ]);
    if (vendorLookupError) throw vendorLookupError;
    if (profileLookupError) throw profileLookupError;
    existingVendor = vendor;
    existingProfile = profile;
    if (existingVendor) {
      const { data: assignments, error: assignmentsError } = await admin.from("vendor_category_assignments")
        .select("category_id").eq("vendor_id", existingVendor.id);
      if (assignmentsError) throw assignmentsError;
      existingCategoryIds = (assignments ?? []).map((assignment) => assignment.category_id);
    }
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

      const trialEnd = existingVendor.subscription_plan === "trial"
        ? new Date(Date.now() + 7 * 24 * 60 * 60_000).toISOString()
        : null;
      const { data: claimed, error: claimError } = await admin.from("vendors").update({
        owner_id: userId,
        business_name: input.businessName,
        email: input.email || existingVendor.email,
        category_id: mainCategory.id,
        ...(trialEnd ? {
          trial_ends_at: trialEnd,
          subscription_ends_at: trialEnd,
          ...(existingVendor.status === "active" || existingVendor.status === "proxy_approved"
            ? { is_store_active: true }
            : {}),
        } : {}),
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
        category_id: mainCategory.id,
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

    if (!vendorId) throw new HttpError(500, "Could not create your vendor profile.");
    const { error: assignmentDeleteError } = await admin.from("vendor_category_assignments").delete().eq("vendor_id", vendorId);
    if (assignmentDeleteError) throw assignmentDeleteError;
    const { error: assignmentInsertError } = await admin.from("vendor_category_assignments").insert([
      { vendor_id: vendorId, category_id: mainCategory.id },
      ...subcategoryIds.map((categoryId) => ({ vendor_id: vendorId, category_id: categoryId })),
    ]);
    if (assignmentInsertError) throw assignmentInsertError;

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
      const { error: vendorRollbackError } = await admin.from("vendors").update({
        owner_id: null,
        business_name: existingVendor?.business_name,
        email: existingVendor?.email,
        category_id: existingVendor?.category_id,
      }).eq("id", vendorId).eq("owner_id", userId);
      if (vendorRollbackError) console.error("Could not restore the unclaimed vendor profile.", vendorRollbackError);
      const { error: assignmentDeleteError } = await admin.from("vendor_category_assignments").delete().eq("vendor_id", vendorId);
      if (assignmentDeleteError) console.error("Could not remove incomplete vendor category assignments.", assignmentDeleteError);
      if (existingCategoryIds.length) {
        const { error: assignmentRestoreError } = await admin.from("vendor_category_assignments").insert(
          existingCategoryIds.map((categoryId) => ({ vendor_id: vendorId, category_id: categoryId })),
        );
        if (assignmentRestoreError) console.error("Could not restore vendor category assignments.", assignmentRestoreError);
      }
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

export async function completeVendorAccountSignup(input: Pick<VendorSignupInput, "fullName" | "businessName" | "mainCategoryId" | "categoryIds" | "privacyAccepted">) {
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
