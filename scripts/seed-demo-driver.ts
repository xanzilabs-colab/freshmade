import { config } from "dotenv";
import { createClient } from "@supabase/supabase-js";

config({ path: ".env.local" });

async function main() {
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const email = process.env.DEMO_DRIVER_EMAIL?.trim().toLowerCase();
const password = process.env.DEMO_DRIVER_PASSWORD;
const name = process.env.DEMO_DRIVER_NAME?.trim() || "Demo Driver";
const vehicle = process.env.DEMO_DRIVER_VEHICLE === "bike" ? "bike" : "car";
const appUrl = process.env.NEXT_PUBLIC_APP_URL;

if (!supabaseUrl || !serviceRoleKey) {
  throw new Error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local.");
}
if (!email || !password || password.length < 12) {
  throw new Error("Set DEMO_DRIVER_EMAIL and a DEMO_DRIVER_PASSWORD of at least 12 characters in .env.local.");
}
if (!appUrl) throw new Error("Set NEXT_PUBLIC_APP_URL to the deployed app URL in .env.local.");

const admin = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const { data: listedUsers, error: listError } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
if (listError) throw listError;
const existing = listedUsers.users.find((user) => user.email?.toLowerCase() === email);
let userId = existing?.id;

if (existing) {
  const { data: profile, error: profileError } = await admin.from("profiles")
    .select("role")
    .eq("id", existing.id)
    .single();
  if (profileError) throw profileError;
  if (profile.role !== "driver") {
    throw new Error("That email already belongs to a non-driver account. Choose a separate demo driver email.");
  }
  const { data: driver, error: driverError } = await admin.from("driver_profiles")
    .select("is_demo")
    .eq("user_id", existing.id)
    .maybeSingle();
  if (driverError) throw driverError;
  if (driver && !driver.is_demo) {
    throw new Error("That email belongs to a real driver account. Choose a separate demo driver email.");
  }
  const { error: passwordError } = await admin.auth.admin.updateUserById(existing.id, {
    password,
    email_confirm: true,
  });
  if (passwordError) throw passwordError;
} else {
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error || !data.user) throw error ?? new Error("Could not create the demo driver account.");
  userId = data.user.id;
}

if (!userId) throw new Error("Could not resolve the demo driver account.");

const { data: profile, error: profileUpdateError } = await admin.from("profiles")
  .update({ role: "driver", full_name: name, is_guest: false })
  .eq("id", userId)
  .select("id")
  .single();
if (profileUpdateError) throw profileUpdateError;
if (!profile) throw new Error("The new auth account has no profile row; check the Supabase profile trigger.");

const { error: driverProfileError } = await admin.from("driver_profiles").upsert({
  user_id: userId,
  display_name: name,
  vehicle_type: vehicle,
  is_on_duty: false,
  is_demo: true,
}, { onConflict: "user_id" });
if (driverProfileError) throw driverProfileError;

console.log(`Demo driver account ready: ${email}`);
console.log(`Sign in at ${new URL("/driver/login", appUrl)} using the email and password in .env.local.`);
console.log(`Demo deliveries: ${new URL("/driver", appUrl)}`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
