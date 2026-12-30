import "server-only";
import { createHash, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { HttpError } from "./errors";
import { normalizePhone } from "./phone";
import { supabaseAdmin } from "./supabase/admin";
import { supabaseServer } from "./supabase/server";
import { sendWa } from "./wa/send";
import { requireWhatsAppAuth } from "./whatsapp-auth";
import { manualDriverAuthEmail } from "./manual-driver-auth";

type Purpose = "vendor" | "customer" | "driver";
type CodePurpose = Purpose | "vendor_signup" | "driver_signup";
const hash = (phone: string, code: string) => {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 32) throw new HttpError(503, "WhatsApp verification is unavailable. Contact support.");
  return createHash("sha256").update(`${phone}:${code}:${secret}`).digest("hex");
};

async function createCode(phone: string, purpose: CodePurpose) {
  requireWhatsAppAuth();
  const admin = supabaseAdmin();
  const since = new Date(Date.now() - 15 * 60_000).toISOString();
  const { count, error: countError } = await admin.from("login_codes").select("id", { count: "exact", head: true })
    .eq("phone_e164", phone).eq("purpose", purpose).gte("created_at", since);
  if (countError) throw countError;
  if ((count ?? 0) >= 3) throw new HttpError(429, "Too many codes requested. Try again later.");

  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const codeId = randomUUID();
  const { error } = await admin.from("login_codes").insert({
    id: codeId,
    phone_e164: phone,
    purpose,
    code_hash: hash(phone, code),
    expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
  });
  if (error) throw error;
  try {
    await sendWa(
      phone,
      { type: "text", body: `Your Fetcha sign-in code is ${code}. It expires in 10 minutes. Never share it.` },
      { name: "login_code", vars: [code, code] },
      undefined,
      { templateFirst: true },
    );
  } catch (sendError) {
    const { error: deleteError } = await admin.from("login_codes").delete().eq("id", codeId);
    if (deleteError) throw deleteError;
    if (sendError instanceof HttpError && sendError.code === "whatsapp_window_closed") {
      const codeName = purpose === "vendor_signup" ? "whatsapp_window_closed_signup" : "whatsapp_window_closed";
      throw new HttpError(409, sendError.message, codeName);
    }
    const detail = sendError instanceof Error ? sendError.message : String(sendError);
    console.error("WhatsApp verification code delivery failed.", { purpose, error: detail });
    throw new HttpError(503, `WhatsApp code delivery failed: ${detail.slice(0, 300)}`);
  }
}

export async function sendLoginCode(inputPhone: string, purpose: Purpose) {
  requireWhatsAppAuth();
  const phone = normalizePhone(inputPhone);
  if (!phone) throw new HttpError(400, "Enter a valid South African number.");
  const admin = supabaseAdmin();
  let hasIdentity: boolean;
  if (purpose === "vendor") {
    const { data: vendor, error: vendorError } = await admin.from("vendors").select("id").eq("whatsapp_e164", phone)
      .not("owner_id", "is", null).maybeSingle();
    if (vendorError) throw vendorError;
    if (vendor) {
      hasIdentity = true;
    } else {
      const { data: profile, error: profileError } = await admin.from("profiles").select("id").eq("phone_e164", phone)
        .eq("phone_verified", true).eq("role", "vendor").maybeSingle();
      if (profileError) throw profileError;
      hasIdentity = Boolean(profile);
    }
  } else {
    const { data: profile, error: profileError } = await admin.from("profiles").select("id").eq("phone_e164", phone).eq("phone_verified", true)
      .eq("role", purpose).maybeSingle();
    if (profileError) throw profileError;
    hasIdentity = Boolean(profile);
  }
  const needsSignup = purpose === "vendor" && !hasIdentity;
  if (hasIdentity) await createCode(phone, purpose);
  return {
    phone,
    needsSignup,
    ...(purpose === "customer" || purpose === "driver" ? { requiresWhatsAppLogin: !hasIdentity } : {}),
  };
}

export async function sendCustomerPhoneLinkCode(inputPhone: string, userId: string) {
  requireWhatsAppAuth();
  const phone = normalizePhone(inputPhone);
  if (!phone) throw new HttpError(400, "Enter a valid South African number.");
  const admin = supabaseAdmin();
  const { data: existingProfile, error } = await admin.from("profiles").select("id").eq("phone_e164", phone).maybeSingle();
  if (error) throw error;
  if (existingProfile && existingProfile.id !== userId) {
    throw new HttpError(409, "This WhatsApp number is already linked to another account. Sign in to that account instead.");
  }
  await createCode(phone, "customer");
  return { phone };
}

export async function sendVendorPhoneLinkCode(inputPhone: string, userId: string) {
  requireWhatsAppAuth();
  const phone = normalizePhone(inputPhone);
  if (!phone) throw new HttpError(400, "Enter a valid South African number.");
  const admin = supabaseAdmin();
  const { data: vendor, error: vendorError } = await admin.from("vendors")
    .select("id,whatsapp_e164").eq("owner_id", userId).maybeSingle();
  if (vendorError) throw vendorError;
  if (!vendor) throw new HttpError(403, "This account has no vendor profile.");
  if (vendor.whatsapp_e164 && vendor.whatsapp_e164 !== phone) {
    throw new HttpError(409, "A WhatsApp number is already linked to this shop. Contact support to change it.");
  }
  const [{ data: existingVendor, error: existingVendorError }, { data: existingProfile, error: profileError }] = await Promise.all([
    admin.from("vendors").select("id").eq("whatsapp_e164", phone).maybeSingle(),
    admin.from("profiles").select("id,phone_verified").eq("phone_e164", phone).maybeSingle(),
  ]);
  if (existingVendorError) throw existingVendorError;
  if (profileError) throw profileError;
  if (existingVendor && existingVendor.id !== vendor.id) {
    throw new HttpError(409, "This WhatsApp number is already linked to another shop.");
  }
  if (existingProfile && existingProfile.id !== userId) {
    throw new HttpError(409, "This WhatsApp number is already linked to another account.");
  }
  if (vendor.whatsapp_e164 === phone && existingProfile?.id === userId && existingProfile.phone_verified) {
    return { phone, alreadyLinked: true };
  }
  await createCode(phone, "vendor");
  return { phone, alreadyLinked: false };
}

export async function sendDriverPhoneLinkCode(inputPhone: string, userId: string) {
  requireWhatsAppAuth();
  const phone = normalizePhone(inputPhone);
  if (!phone) throw new HttpError(400, "Enter a valid South African number.");
  const admin = supabaseAdmin();
  const { data: current, error: currentError } = await admin.from("profiles")
    .select("role,phone_e164,phone_verified").eq("id", userId).single();
  if (currentError) throw currentError;
  if (current.role !== "driver") throw new HttpError(403, "Driver access required.");
  const { data: existing, error } = await admin.from("profiles").select("id").eq("phone_e164", phone).maybeSingle();
  if (error) throw error;
  if (existing && existing.id !== userId) {
    throw new HttpError(409, "This WhatsApp number is already linked to another account.");
  }
  if (current.phone_e164 === phone && current.phone_verified) return { phone, alreadyLinked: true };
  await createCode(phone, "driver");
  return { phone, alreadyLinked: false };
}

export async function sendVendorSignupCode(inputPhone: string) {
  requireWhatsAppAuth();
  const phone = normalizePhone(inputPhone);
  if (!phone) throw new HttpError(400, "Enter a valid South African number.");
  await createCode(phone, "vendor_signup");
  return { phone };
}

export async function sendDriverSignupCode(inputPhone: string) {
  requireWhatsAppAuth();
  const phone = normalizePhone(inputPhone);
  if (!phone) throw new HttpError(400, "Enter a valid South African number.");
  await createCode(phone, "driver_signup");
  return { phone };
}

export async function verifyVendorCode(inputPhone: string, inputCode: string): Promise<{
  phone: string;
  tokenHash: string;
  userId: string;
}> {
  const result = await verifyLoginCode(inputPhone, inputCode, "vendor");
  if (!("tokenHash" in result) || typeof result.tokenHash !== "string" || typeof result.userId !== "string") {
    throw new HttpError(500, "Could not create a vendor sign-in session.");
  }
  return { phone: result.phone, tokenHash: result.tokenHash, userId: result.userId };
}

async function readValidCode(inputPhone: string, inputCode: string, purpose: CodePurpose) {
  const phone = normalizePhone(inputPhone);
  const code = inputCode.replace(/\D/g, "");
  if (!phone || !/^\d{6}$/.test(code)) throw new HttpError(400, "Invalid or expired code.");
  const admin = supabaseAdmin();
  const { data: row, error } = await admin.from("login_codes").select("id,code_hash,attempts")
    .eq("phone_e164", phone).eq("purpose", purpose).is("consumed_at", null)
    .gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw error;
  if (!row || row.attempts >= 5) throw new HttpError(400, "Invalid or expired code.");
  const actual = Buffer.from(hash(phone, code));
  const expected = Buffer.from(row.code_hash);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    const { error: updateError } = await admin.from("login_codes").update({ attempts: row.attempts + 1 }).eq("id", row.id);
    if (updateError) throw updateError;
    throw new HttpError(400, "Invalid or expired code.");
  }
  return { phone, admin, row };
}

async function consumeCode(admin: ReturnType<typeof supabaseAdmin>, id: string) {
  const { data, error } = await admin.from("login_codes").update({ consumed_at: new Date().toISOString() })
    .eq("id", id).is("consumed_at", null).select("id").maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError(400, "Invalid or expired code.");
}

export async function verifyVendorSignupCode(inputPhone: string, inputCode: string) {
  const { phone, admin, row } = await readValidCode(inputPhone, inputCode, "vendor_signup");
  await consumeCode(admin, row.id);
  return { phone };
}

export async function verifyDriverSignupCode(inputPhone: string, inputCode: string) {
  const { phone, admin, row } = await readValidCode(inputPhone, inputCode, "driver_signup");
  await consumeCode(admin, row.id);
  return { phone };
}

export async function verifyLoginCode(inputPhone: string, inputCode: string, purpose: Purpose) {
  const { phone, admin, row } = await readValidCode(inputPhone, inputCode, purpose);
  let userId: string | null = null;
  if (purpose === "vendor") {
    const { data: vendor, error: vendorError } = await admin.from("vendors").select("owner_id")
      .eq("whatsapp_e164", phone).maybeSingle();
    if (vendorError) throw vendorError;
    userId = vendor?.owner_id ?? null;
    if (!userId) {
      const { data: profile, error: profileError } = await admin.from("profiles").select("id")
        .eq("phone_e164", phone).eq("phone_verified", true).eq("role", "vendor").maybeSingle();
      if (profileError) throw profileError;
      userId = profile?.id ?? null;
    }
    if (!userId) throw new HttpError(400, "Invalid or expired code.");
  } else {
    const { data, error: identityError } = await admin.from("profiles").select("id").eq("phone_e164", phone)
      .eq("phone_verified", true).eq("role", purpose).single();
    if (identityError) throw new HttpError(400, "Invalid or expired code.");
    userId = data.id;
  }
  if (!userId) throw new HttpError(400, "Invalid or expired code.");
  const { data: account, error: accountError } = await admin.auth.admin.getUserById(userId);
  if (accountError) throw new HttpError(500, "Could not load sign-in identity.");
  let email = account.user?.email;
  if ((purpose === "customer" || purpose === "driver") && !email) {
    email = purpose === "driver"
      ? manualDriverAuthEmail(phone)
      : `c${phone.replace(/\D/g, "")}@customers.freshamade.co.za`;
    const { error } = await admin.auth.admin.updateUserById(userId, { email, email_confirm: true });
    if (error) throw new HttpError(500, "Could not prepare customer sign-in.");
  }
  if (!email) throw new HttpError(500, `${purpose === "vendor" ? "Vendor" : purpose === "driver" ? "Driver" : "Customer"} sign-in identity is unavailable.`);
  const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (linkError || !link.properties?.hashed_token) throw new HttpError(500, "Could not sign in.");
  if (purpose === "vendor") {
    await consumeCode(admin, row.id);
    return { phone, tokenHash: link.properties.hashed_token, userId };
  }
  const supabase = await supabaseServer();
  const { data: signIn, error: signInError } = await supabase.auth.verifyOtp({ token_hash: link.properties.hashed_token, type: "magiclink" });
  if (signInError) throw new HttpError(500, "Could not sign in.");
  if (!signIn.session || signIn.user?.id !== userId) throw new HttpError(500, "Could not establish a sign-in session.");
  if (purpose === "customer") {
    const { error: contactError } = await admin.from("wa_contacts").upsert({
      phone_e164: phone,
      user_id: userId,
    }, { onConflict: "phone_e164" });
    if (contactError) throw contactError;
  }

  await consumeCode(admin, row.id);
  return { phone, session: signIn.session };
}

export async function verifyDriverPhoneLinkCode(inputPhone: string, inputCode: string, userId: string) {
  const { phone, admin, row } = await readValidCode(inputPhone, inputCode, "driver");
  const { data: current, error: currentError } = await admin.from("profiles")
    .select("role,phone_e164").eq("id", userId).single();
  if (currentError) throw currentError;
  if (current.role !== "driver") throw new HttpError(403, "Driver access required.");
  const { data: existing, error: existingError } = await admin.from("profiles")
    .select("id").eq("phone_e164", phone).maybeSingle();
  if (existingError) throw existingError;
  if (existing && existing.id !== userId) {
    throw new HttpError(409, "This WhatsApp number is already linked to another account.");
  }
  const { error: updateError } = await admin.from("profiles").update({
    phone_e164: phone,
    phone_verified: true,
    is_guest: false,
  }).eq("id", userId);
  if (updateError?.code === "23505") throw new HttpError(409, "This WhatsApp number is already linked to another account.");
  if (updateError) throw updateError;

  const { data: driver, error: driverError } = await admin.from("driver_profiles")
    .select("manually_onboarded").eq("user_id", userId).single();
  if (driverError) throw driverError;
  if (driver.manually_onboarded) {
    const { error: auditError } = await admin.from("manual_driver_audit").insert({
      driver_id: userId,
      actor_id: userId,
      event: "whatsapp_changed",
      details: { from: current.phone_e164, to: phone },
    });
    if (auditError) throw auditError;
  }
  await consumeCode(admin, row.id);
  return { phone };
}

export async function verifyPhoneLinkCode(inputPhone: string, inputCode: string, userId: string, expectedRole: "customer" | "admin") {
  const { phone, admin, row } = await readValidCode(inputPhone, inputCode, "customer");
  const { data: profile, error: profileError } = await admin.from("profiles").select("role").eq("id", userId).single();
  if (profileError) throw profileError;
  if (profile.role !== expectedRole) throw new HttpError(403, `${expectedRole === "admin" ? "Admin" : "Customer"} access required.`);

  const { data: existingProfile, error: ownerError } = await admin.from("profiles").select("id").eq("phone_e164", phone).maybeSingle();
  if (ownerError) throw ownerError;
  if (existingProfile && existingProfile.id !== userId) {
    throw new HttpError(409, "This WhatsApp number is already linked to another account. Sign in to that account instead.");
  }

  const { error: updateError } = await admin.from("profiles").update({
    phone_e164: phone,
    phone_verified: true,
    is_guest: false,
  }).eq("id", userId);
  if (updateError?.code === "23505") throw new HttpError(409, "This WhatsApp number is already linked to another account.");
  if (updateError) throw updateError;

  const { error: contactError } = await admin.from("wa_contacts").upsert({
    phone_e164: phone,
    user_id: userId,
    opted_in: false,
  }, { onConflict: "phone_e164" });
  if (contactError) throw contactError;
  await consumeCode(admin, row.id);
  return { phone };
}

export async function verifyCustomerPhoneLinkCode(inputPhone: string, inputCode: string, userId: string) {
  return verifyPhoneLinkCode(inputPhone, inputCode, userId, "customer");
}

export async function verifyVendorPhoneLinkCode(inputPhone: string, inputCode: string, userId: string) {
  const { phone, admin, row } = await readValidCode(inputPhone, inputCode, "vendor");
  const { data: vendor, error: vendorError } = await admin.from("vendors")
    .select("id,whatsapp_e164").eq("owner_id", userId).maybeSingle();
  if (vendorError) throw vendorError;
  if (!vendor) throw new HttpError(403, "This account has no vendor profile.");
  if (vendor.whatsapp_e164 && vendor.whatsapp_e164 !== phone) {
    throw new HttpError(409, "A WhatsApp number is already linked to this shop. Contact support to change it.");
  }

  const [{ data: existingVendor, error: existingVendorError }, { data: existingProfile, error: profileError }] = await Promise.all([
    admin.from("vendors").select("id").eq("whatsapp_e164", phone).maybeSingle(),
    admin.from("profiles").select("id").eq("phone_e164", phone).maybeSingle(),
  ]);
  if (existingVendorError) throw existingVendorError;
  if (profileError) throw profileError;
  if (existingVendor && existingVendor.id !== vendor.id) {
    throw new HttpError(409, "This WhatsApp number is already linked to another shop.");
  }
  if (existingProfile && existingProfile.id !== userId) {
    throw new HttpError(409, "This WhatsApp number is already linked to another account.");
  }

  const { data: existingContact, error: contactLookupError } = await admin.from("wa_contacts")
    .select("user_id,vendor_id").eq("phone_e164", phone).maybeSingle();
  if (contactLookupError) throw contactLookupError;
  if ((existingContact?.user_id && existingContact.user_id !== userId)
    || (existingContact?.vendor_id && existingContact.vendor_id !== vendor.id)) {
    throw new HttpError(409, "This WhatsApp number is already connected to another Fetcha account.");
  }

  const { data: currentProfile, error: currentProfileError } = await admin.from("profiles")
    .select("phone_e164,phone_verified,is_guest").eq("id", userId).single();
  if (currentProfileError) throw currentProfileError;
  const previousPhone = vendor.whatsapp_e164;
  const { error: vendorUpdateError } = await admin.from("vendors")
    .update({ whatsapp_e164: phone }).eq("id", vendor.id).eq("owner_id", userId);
  if (vendorUpdateError?.code === "23505") throw new HttpError(409, "This WhatsApp number is already linked to another shop.");
  if (vendorUpdateError) throw vendorUpdateError;

  const { error: profileUpdateError } = await admin.from("profiles").update({
    phone_e164: phone,
    phone_verified: true,
    is_guest: false,
  }).eq("id", userId);
  if (profileUpdateError) {
    const { error: rollbackError } = await admin.from("vendors")
      .update({ whatsapp_e164: previousPhone }).eq("id", vendor.id).eq("owner_id", userId);
    if (rollbackError) console.error("Could not roll back vendor WhatsApp linking after profile update failed.", rollbackError);
    if (profileUpdateError.code === "23505") throw new HttpError(409, "This WhatsApp number is already linked to another account.");
    throw profileUpdateError;
  }

  const { error: contactError } = await admin.from("wa_contacts").upsert({
    phone_e164: phone,
    user_id: userId,
    vendor_id: vendor.id,
    opted_in: true,
  }, { onConflict: "phone_e164" });
  if (contactError) {
    const { error: profileRollbackError } = await admin.from("profiles").update({
      phone_e164: currentProfile.phone_e164,
      phone_verified: currentProfile.phone_verified,
      is_guest: currentProfile.is_guest,
    }).eq("id", userId).eq("phone_e164", phone);
    if (profileRollbackError) console.error("Could not roll back profile WhatsApp linking after contact update failed.", profileRollbackError);
    const { error: vendorRollbackError } = await admin.from("vendors")
      .update({ whatsapp_e164: previousPhone }).eq("id", vendor.id).eq("owner_id", userId);
    if (vendorRollbackError) console.error("Could not roll back vendor WhatsApp linking after contact update failed.", vendorRollbackError);
    throw contactError;
  }

  await consumeCode(admin, row.id);
  return { phone };
}
