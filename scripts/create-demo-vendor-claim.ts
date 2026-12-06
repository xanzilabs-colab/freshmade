import { createHash, randomBytes } from "node:crypto";
import { config } from "dotenv";
import { createClient } from "@supabase/supabase-js";
import { normalizePhone } from "../src/lib/phone";

config({ path: ".env.local" });

async function main() {
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const appUrl = process.env.NEXT_PUBLIC_APP_URL;
const phoneInput = process.env.DEMO_VENDOR_PHONE;

if (!supabaseUrl || !serviceRoleKey) {
  throw new Error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local.");
}
if (!appUrl) throw new Error("Set NEXT_PUBLIC_APP_URL to the deployed app URL in .env.local.");
if (!phoneInput) throw new Error("Set DEMO_VENDOR_PHONE to a number you control in .env.local.");

const phone = normalizePhone(phoneInput);
if (!phone) throw new Error("DEMO_VENDOR_PHONE must be a valid South African phone number.");

const baseUrl = new URL(appUrl);
if (!["https:", "http:"].includes(baseUrl.protocol)) {
  throw new Error("NEXT_PUBLIC_APP_URL must use HTTP or HTTPS.");
}

const admin = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const { data: vendor, error: vendorError } = await admin.from("vendors")
  .select("id,owner_id,is_demo,slug")
  .eq("slug", "mmas-home-kitchen")
  .single();
if (vendorError) throw vendorError;
if (!vendor.is_demo) throw new Error("Mma's Home Kitchen is not marked as a demo vendor.");
if (vendor.owner_id) {
  console.log("The demo vendor is already claimed; no new claim link was created.");
  console.log(`Public read-only preview: ${new URL(`/vendor/demo/${vendor.id}`, baseUrl)}`);
  console.log("To edit it, sign in with the WhatsApp number that claimed the vendor.");
  return;
}

const { data: phoneOwner, error: phoneError } = await admin.from("vendors")
  .select("id")
  .eq("whatsapp_e164", phone)
  .neq("id", vendor.id)
  .maybeSingle();
if (phoneError) throw phoneError;
if (phoneOwner) throw new Error("That phone number is already assigned to another vendor.");

const { data: existingProfile, error: profileError } = await admin.from("profiles")
  .select("id")
  .eq("phone_e164", phone)
  .maybeSingle();
if (profileError) throw profileError;
if (existingProfile) {
  throw new Error("That phone number is already linked to an account. The claim flow creates a separate vendor account, so use a number not already registered in Freshamade.");
}

const { data: updatedVendor, error: updateError } = await admin.from("vendors")
  .update({ whatsapp_e164: phone })
  .eq("id", vendor.id)
  .is("owner_id", null)
  .select("id")
  .maybeSingle();
if (updateError) throw updateError;
if (!updatedVendor) throw new Error("The demo vendor was claimed while preparing the link. No claim link was created.");

const token = randomBytes(32).toString("base64url");
const tokenHash = createHash("sha256").update(token).digest("hex");
const { error: tokenError } = await admin.from("vendor_claim_tokens").insert({
  token_hash: tokenHash,
  vendor_id: vendor.id,
  phone_e164: phone,
  purpose: "claim",
  expires_at: new Date(Date.now() + 24 * 60 * 60_000).toISOString(),
});
if (tokenError) throw tokenError;

console.log(`One-time claim link (expires in 24 hours): ${new URL(`/vendor/claim/${token}`, baseUrl)}`);
console.log(`After claiming, open: ${new URL(`/vendor/demo/${vendor.id}`, baseUrl)}`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
