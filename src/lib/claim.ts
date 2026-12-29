import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { HttpError } from "./errors";
import { supabaseAdmin } from "./supabase/admin";
import { supabaseServer } from "./supabase/server";
import { oneRelation } from "./supabase/relations";
import appConfig from "../../config/fetcha-apps.json";

const digest = (token: string) => createHash("sha256").update(token).digest("hex");
export async function createClaimLink(vendorId: string, phone: string) {
  const vendorHost = appConfig.portalHosts.find(({ role }) => role === "vendor")?.host;
  if (!vendorHost) throw new Error("Vendor portal host is not configured.");
  const token = randomBytes(32).toString("base64url");
  const { error } = await supabaseAdmin().from("vendor_claim_tokens").insert({ token_hash: digest(token), vendor_id: vendorId, phone_e164: phone, purpose: "claim", expires_at: new Date(Date.now() + 24 * 60 * 60_000).toISOString() });
  if (error) throw error;
  return `https://${vendorHost}/vendor/claim/${token}`;
}

export async function completeClaim(token: string, password?: string) {
  if (password && password.length < 8) throw new HttpError(400, "Password must be at least 8 characters.");
  const admin = supabaseAdmin();
  const { data: claim, error: claimError } = await admin.from("vendor_claim_tokens")
    .select("vendor_id,phone_e164,expires_at,used_at,vendors(id,business_name,email,owner_id)")
    .eq("token_hash", digest(token)).maybeSingle();
  if (claimError || !claim || claim.used_at || new Date(claim.expires_at) < new Date()) throw new HttpError(410, "This claim link has expired.");
  const vendor = oneRelation(claim.vendors);
  if (!vendor) throw new HttpError(404, "Business profile not found.");
  if (vendor.owner_id) throw new HttpError(409, "This business is already claimed.");
  const { data: existingProfile, error: existingProfileError } = await admin.from("profiles")
    .select("id").eq("phone_e164", claim.phone_e164).maybeSingle();
  if (existingProfileError) throw existingProfileError;
  const email = vendor.email ?? `v${claim.phone_e164.replace(/\D/g, "")}@vendors.freshamade.co.za`;
  const { data: created, error: createError } = await admin.auth.admin.createUser({ email, password: password ?? randomBytes(32).toString("base64url"), email_confirm: true });
  if (createError || !created.user) throw new HttpError(500, "Could not create your vendor account.");
  const { error: profileError } = await admin.from("profiles").update({
    role: "vendor",
    phone_e164: existingProfile ? null : claim.phone_e164,
    phone_verified: true,
    full_name: vendor.business_name,
    is_guest: false,
  }).eq("id", created.user.id);
  if (profileError) {
    const { error: deleteError } = await admin.auth.admin.deleteUser(created.user.id);
    if (deleteError) console.error("Could not remove vendor account after claim profile update failed.", deleteError);
    throw profileError;
  }
  const { data: claimedVendor, error: vendorError } = await admin.from("vendors").update({ owner_id: created.user.id }).eq("id", vendor.id).is("owner_id", null).select("id").maybeSingle();
  if (vendorError) {
    await admin.auth.admin.deleteUser(created.user.id);
    throw vendorError;
  }
  if (!claimedVendor) {
    await admin.auth.admin.deleteUser(created.user.id);
    throw new HttpError(409, "This business was claimed in another session.");
  }
  const { error: tokenError } = await admin.from("vendor_claim_tokens").update({ used_at: new Date().toISOString() }).eq("token_hash", digest(token)).is("used_at", null);
  if (tokenError) throw tokenError;
  const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (linkError || !link.properties?.hashed_token) throw new HttpError(500, "Account created, but sign-in could not be completed.");
  const supabase = await supabaseServer();
  const { error: signInError } = await supabase.auth.verifyOtp({ token_hash: link.properties.hashed_token, type: "magiclink" });
  if (signInError) throw new HttpError(500, "Account created, but sign-in could not be completed.");
}
