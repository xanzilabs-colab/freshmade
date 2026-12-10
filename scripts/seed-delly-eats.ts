import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { loadEnvConfig } from "@next/env";
import { createClient } from "@supabase/supabase-js";
import { normalizePhone } from "../src/lib/phone";
import { parseDellyMenu } from "../src/lib/delly-menu";

loadEnvConfig(process.cwd());

const SHOP_ADDRESS = "Cnr R518 & R579, Lebowakgomo-F, Lebowakgomo, 0737";
const SHOP_HOURS = [
  { dow: 0, open_time: "07:00", close_time: "21:00" },
  { dow: 1, open_time: "07:00", close_time: "21:00" },
  { dow: 2, open_time: "07:00", close_time: "21:00" },
  { dow: 3, open_time: "07:00", close_time: "21:00" },
  { dow: 4, open_time: "07:00", close_time: "21:00" },
  { dow: 5, open_time: "07:00", close_time: "22:00" },
  { dow: 6, open_time: "07:00", close_time: "22:00" },
];

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Set ${name} before seeding Delly Eats.`);
  return value;
}

function stableUuid(value: string): string {
  const bytes = createHash("sha256").update(value).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

async function main() {
  const email = requiredEnv("DELLY_EATS_EMAIL").toLowerCase();
  const password = requiredEnv("DELLY_EATS_PASSWORD");
  const whatsappInput = requiredEnv("DELLY_EATS_WHATSAPP");
  const whatsapp = normalizePhone(whatsappInput);
  if (!whatsapp) throw new Error("DELLY_EATS_WHATSAPP must be a valid South African WhatsApp number.");
  const supabaseUrl = requiredEnv("NEXT_PUBLIC_SUPABASE_URL");
  const serviceRoleKey = requiredEnv("SUPABASE_SERVICE_ROLE_KEY");
  const menuJson = readFileSync("delly_menu.json", "utf8").replace(/^\uFEFF/, "");
  const menu = parseDellyMenu(JSON.parse(menuJson) as unknown);
  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: foodCategory, error: categoryError } = await admin.from("categories")
    .select("id").eq("slug", "burgers-fast-food-mains").single();
  if (categoryError) throw categoryError;

  const { data: existingVendor, error: vendorLookupError } = await admin.from("vendors")
    .select("id,owner_id,slug").eq("slug", "delly-eats").maybeSingle();
  if (vendorLookupError) throw vendorLookupError;

  let existingUser = null;
  for (let page = 1; ; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    existingUser = data.users.find((user) => user.email?.toLowerCase() === email) ?? null;
    if (existingUser || data.users.length < 1000) break;
  }
  if (existingVendor?.owner_id && existingVendor.owner_id !== existingUser?.id) {
    throw new Error("The delly-eats shop is already owned by a different account.");
  }
  if (existingUser) {
    const { data: otherOwnedVendor, error: ownedVendorError } = await admin.from("vendors")
      .select("id,slug").eq("owner_id", existingUser.id).neq("slug", "delly-eats").maybeSingle();
    if (ownedVendorError) throw ownedVendorError;
    if (otherOwnedVendor) throw new Error(`This account already owns the ${otherOwnedVendor.slug} shop.`);
  }

  let userId = existingUser?.id;
  if (existingUser) {
    const { error } = await admin.auth.admin.updateUserById(existingUser.id, {
      password,
      email_confirm: true,
    });
    if (error) throw error;
  } else {
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });
    if (error || !data.user) throw error ?? new Error("Could not create the Delly Eats account.");
    userId = data.user.id;
  }
  if (!userId) throw new Error("Could not resolve the Delly Eats account ID.");

  const { data: profile, error: profileError } = await admin.from("profiles")
    .update({ role: "vendor", full_name: "Delly Eats", is_guest: false })
    .eq("id", userId).select("id").maybeSingle();
  if (profileError) throw profileError;
  if (!profile) throw new Error(`Could not find a profile for ${email}.`);

  const shopDetails = {
    owner_id: userId,
    slug: "delly-eats",
    business_name: "Delly Eats",
    description: "Fried chicken, wings, burgers and more.",
    category_id: foodCategory.id,
    public_area_label: SHOP_ADDRESS,
    whatsapp_e164: whatsapp,
    email,
    accepts_delivery: true,
    accepts_collection: true,
    default_prep_minutes: 20,
  };
  let vendorId = existingVendor?.id;
  if (existingVendor) {
    const { error } = await admin.from("vendors").update(shopDetails).eq("id", existingVendor.id);
    if (error) throw error;
  } else {
    const { data, error } = await admin.from("vendors").insert({
      ...shopDetails,
      status: "draft",
      is_checked_in: false,
    }).select("id").single();
    if (error) throw error;
    vendorId = data.id;
  }
  if (!vendorId) throw new Error("Could not resolve the Delly Eats shop ID.");

  const { data: privateLocation, error: privateLocationError } = await admin.from("vendor_private")
    .select("vendor_id").eq("vendor_id", vendorId).maybeSingle();
  if (privateLocationError) throw privateLocationError;
  if (privateLocation) {
    const { error } = await admin.from("vendor_private").update({ location_note: SHOP_ADDRESS }).eq("vendor_id", vendorId);
    if (error) throw error;
  } else {
    const { error } = await admin.from("vendor_private").insert({ vendor_id: vendorId, location_note: SHOP_ADDRESS });
    if (error) throw error;
  }

  const { error: hoursError } = await admin.from("vendor_hours").upsert(
    SHOP_HOURS.map((hours) => ({ ...hours, vendor_id: vendorId })),
    { onConflict: "vendor_id,dow" },
  );
  if (hoursError) throw hoursError;

  const productRows = menu.map((product) => ({
    id: stableUuid(`delly-eats:product:${product.sourceId}`),
    vendor_id: vendorId,
    name: product.name,
    description: product.description,
    menu_category: product.menuCategory,
    price_cents: product.priceCents,
    is_available: product.isAvailable,
    ready_now: false,
    sort_order: product.sortOrder,
  }));
  const { error: productError } = await admin.from("products").upsert(productRows, { onConflict: "id" });
  if (productError) throw productError;

  const imageRows = menu.flatMap((product) => product.imageUrl ? [{
    id: stableUuid(`delly-eats:image:${product.sourceId}`),
    product_id: stableUuid(`delly-eats:product:${product.sourceId}`),
    path: product.imageUrl,
    sort_order: 0,
  }] : []);
  if (imageRows.length) {
    const { error: imageError } = await admin.from("product_images").upsert(imageRows, { onConflict: "id" });
    if (imageError) throw imageError;
  }

  console.log(`Seeded Delly Eats (${menu.length} menu items, ${imageRows.length} linked images).`);
  console.log(`Vendor login: ${email}`);
  console.log(`Address: ${SHOP_ADDRESS}`);
  console.log("Shop status: draft; complete the approval checklist and submit for review.");
}

main().catch((error: unknown) => {
  console.error("Could not seed Delly Eats:", error);
  process.exitCode = 1;
});
