import { loadEnvConfig } from "@next/env";
import { createClient } from "@supabase/supabase-js";

loadEnvConfig(process.cwd());

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw new Error("Set Supabase URL and service-role key before seeding staff.");
const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

async function seed(role: "admin" | "driver", email?: string, password?: string, name?: string, vehicle?: string) {
  if (!email || !password) throw new Error(`Missing ${role} email or password.`);
  const { data: users, error: listError } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (listError) throw listError;
  const existing = users.users.find((user) => user.email === email);
  let userId = existing?.id;
  if (existing) {
    const { error } = await admin.auth.admin.updateUserById(existing.id, { password, email_confirm: true });
    if (error) throw error;
  } else {
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (error || !data.user) throw error ?? new Error(`Could not create ${role} account.`);
    userId = data.user.id;
  }
  const { error: profileError } = await admin.from("profiles").update({ role, full_name: name ?? email, is_guest: false }).eq("id", userId!);
  if (profileError) throw profileError;
  if (role === "driver") {
    const { error } = await admin.from("driver_profiles").upsert({ user_id: userId!, display_name: name ?? email, vehicle_type: vehicle === "bike" ? "bike" : "car" });
    if (error) throw error;
  }
  console.log(`Seeded ${role} account: ${email}`);
}

async function main() {
  await seed("admin", process.env.ADMIN_EMAIL, process.env.ADMIN_PASSWORD, process.env.ADMIN_NAME);
  for (const driver of [
    { email: process.env.DRIVER1_EMAIL, password: process.env.DRIVER1_PASSWORD, name: process.env.DRIVER1_NAME, vehicle: process.env.DRIVER1_VEHICLE },
    { email: process.env.DRIVER2_EMAIL, password: process.env.DRIVER2_PASSWORD, name: process.env.DRIVER2_NAME, vehicle: process.env.DRIVER2_VEHICLE },
  ]) {
    if (driver.email || driver.password) {
      await seed("driver", driver.email, driver.password, driver.name, driver.vehicle);
    }
  }
}

main().catch((error: unknown) => {
  console.error("Could not seed staff accounts:", error);
  process.exitCode = 1;
});
