import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export function respond(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

export function preflight(request: Request) {
  return request.method === "OPTIONS" ? new Response("ok", { headers: corsHeaders }) : null;
}

export function serviceClient(): SupabaseClient {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("Supabase Edge Function credentials are not configured.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function requireCustomer(request: Request, listId?: string, requireDraft = false) {
  const authorization = request.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) throw new Error("unauthorized");
  const admin = serviceClient();
  const { data: { user }, error: authError } = await admin.auth.getUser(authorization.slice(7));
  if (authError || !user) throw new Error("unauthorized");
  const { data: profile, error: profileError } = await admin.from("profiles")
    .select("role").eq("id", user.id).maybeSingle();
  if (profileError) throw profileError;
  if (profile?.role !== "customer") throw new Error("forbidden");
  if (listId) {
    const { data: list, error: listError } = await admin.from("shop_lists")
      .select("id,owner_id,status").eq("id", listId).maybeSingle();
    if (listError) throw listError;
    if (!list || list.owner_id !== user.id) throw new Error("not_found");
    if (requireDraft && list.status !== "draft") throw new Error("draft_required");
  }
  return { admin, user };
}

export function statusForError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  if (message === "unauthorized") return 401;
  if (message === "forbidden") return 403;
  if (message === "not_found") return 404;
  if (message === "draft_required") return 409;
  return 500;
}
