import "server-only";
import { cookies } from "next/headers";
import { HttpError } from "./errors";
import { supabaseAdmin } from "./supabase/admin";
import { isSupabaseSessionCookie } from "./supabase/cookie-options";
import { supabaseServer } from "./supabase/server";

export type Role = "customer" | "vendor" | "driver" | "admin";

export async function currentUser() {
  const supabase = await supabaseServer();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) {
    const cookieNames = (await cookies()).getAll()
      .filter(({ name }) => isSupabaseSessionCookie(name))
      .map(({ name }) => name);
    console.warn("Supabase rejected the request session.", {
      errorName: error?.name ?? null,
      errorCode: error?.code ?? null,
      errorStatus: error?.status ?? null,
      errorMessage: error?.message ?? null,
      cookieNames,
    });
    throw new HttpError(401, "Please sign in.");
  }
  return user;
}

export async function requireRole(role: Role) {
  const user = await currentUser();
  if (!user) throw new HttpError(401, "Please sign in.");
  const { data, error } = await supabaseAdmin().from("profiles").select("role").eq("id", user.id).single();
  if (error || data?.role !== role) throw new HttpError(403, "You do not have permission to do that.");
  return user;
}

export async function requireCustomer() {
  const user = await currentUser();
  if (!user) throw new HttpError(401, "Start a customer session first.");
  const { data } = await supabaseAdmin().from("profiles").select("role").eq("id", user.id).single();
  if (data?.role !== "customer") throw new HttpError(403, "Customer access required.");
  return user;
}

export async function requireVendor() {
  const user = await requireRole("vendor");
  const { data: vendor, error } = await supabaseAdmin().from("vendors").select("*").eq("owner_id", user.id).single();
  if (error || !vendor) throw new HttpError(403, "This account has no vendor profile.");
  return { user, vendor };
}
