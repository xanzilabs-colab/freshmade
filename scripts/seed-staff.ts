import { loadEnvConfig } from "@next/env";
import { createClient } from "@supabase/supabase-js";

loadEnvConfig(process.cwd());

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw new Error("Set Supabase URL and service-role key before seeding staff.");
const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

async function seed(role: "admin" | "driver", email?: string, password?: string, name?: string, vehicle?: string) {
  if (!email || !password) throw new Error(`Missing ${role} email or password.`);
  const normalizedEmail = email.trim().toLowerCase();
  const { data: users, error: listError } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (listError) throw listError;
  const existing = users.users.find((user) => user.email?.toLowerCase() === normalizedEmail);
  let userId = existing?.id;
  if (existing) {
    const { error } = await admin.auth.admin.updateUserById(existing.id, { password, email_confirm: true });
    if (error) throw error;
  } else {
    const { data, error } = await admin.auth.admin.createUser({ email: normalizedEmail, password, email_confirm: true });
    if (error || !data.user) throw error ?? new Error(`Could not create ${role} account.`);
    userId = data.user.id;
  }
  const { data: profile, error: profileError } = await admin.from("profiles").update({ role, full_name: name ?? normalizedEmail, is_guest: false }).eq("id", userId!).select("id").maybeSingle();
  if (profileError) throw profileError;
  if (!profile) throw new Error(`Could not find a profile for ${role} account ${normalizedEmail}.`);
  if (role === "driver") {
    const { error } = await admin.from("driver_profiles").upsert({ user_id: userId!, display_name: name ?? normalizedEmail, vehicle_type: vehicle === "bike" ? "bike" : "car", is_demo: false });
    if (error) throw error;
  }
  console.log(`Seeded ${role} account: ${email}`);
}

async function main() {
  if (process.env.ADMIN_EMAIL || process.env.ADMIN_PASSWORD) {
    await seed("admin", process.env.ADMIN_EMAIL, process.env.ADMIN_PASSWORD, process.env.ADMIN_NAME);
  }
  let driversSeeded = 0;
  for (const driver of [
    { email: process.env.DRIVER1_EMAIL, password: process.env.DRIVER1_PASSWORD, name: process.env.DRIVER1_NAME, vehicle: process.env.DRIVER1_VEHICLE },
    { email: process.env.DRIVER2_EMAIL, password: process.env.DRIVER2_PASSWORD, name: process.env.DRIVER2_NAME, vehicle: process.env.DRIVER2_VEHICLE },
  ]) {
    if (driver.email || driver.password) {
      await seed("driver", driver.email, driver.password, driver.name, driver.vehicle);
      driversSeeded += 1;
    }
  }
  if (!driversSeeded && !process.env.ADMIN_EMAIL && !process.env.ADMIN_PASSWORD) {
    throw new Error("Set credentials for ADMIN, DRIVER1, or DRIVER2 before running this script.");
  }
}

main().catch((error: unknown) => {
  console.error("Could not seed staff accounts:", error);
  process.exitCode = 1;
});
