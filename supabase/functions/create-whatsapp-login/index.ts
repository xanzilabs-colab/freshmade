import { createClient } from "npm:@supabase/supabase-js@2";
import { normalizeSouthAfricanWhatsAppNumber } from "../../../src/lib/whatsapp-login.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

async function hmac(value: string, secret: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const pepper = Deno.env.get("WHATSAPP_LOGIN_CODE_SECRET");
  const configuredBusinessNumber = Deno.env.get("WHATSAPP_BUSINESS_NUMBER");
  const businessNumber = configuredBusinessNumber
    ? normalizeSouthAfricanWhatsAppNumber(configuredBusinessNumber)?.slice(1)
    : null;
  if (!url || !anonKey || !serviceKey || !pepper || pepper.length < 32 || !businessNumber) {
    return json({ error: "WhatsApp login is not configured on the server." }, 503);
  }

  const authorization = request.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ")) return json({ error: "Sign in before starting WhatsApp login." }, 401);
  const caller = createClient(url, anonKey, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
  const { data: { user }, error: authError } = await caller.auth.getUser();
  if (authError || !user) return json({ error: "Your session expired. Sign in again." }, 401);

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: profile, error: profileError } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profileError) return json({ error: "Could not verify the customer account." }, 500);
  if (profile?.role !== "customer") return json({ error: "Customer access required." }, 403);

  let input: { deviceId?: unknown };
  try {
    input = await request.json();
  } catch {
    return json({ error: "Invalid request." }, 400);
  }
  if (typeof input.deviceId !== "string" || !/^[a-zA-Z0-9-]{16,80}$/.test(input.deviceId)) {
    return json({ error: "Refresh the page and try again." }, 400);
  }

  for (let attempt = 0; attempt < 12; attempt += 1) {
    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 100_000_000).padStart(8, "0");
    const codeHash = await hmac(`code:${code}`, pepper);
    const deviceHash = await hmac(`device:${input.deviceId}`, pepper);
    const clientIp = request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
    const ipHash = clientIp ? await hmac(`ip:${clientIp}`, pepper) : null;
    const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();
    const { data: pendingId, error } = await admin.rpc("create_pending_login", {
      p_requested_by_user_id: user.id,
      p_code_hash: codeHash,
      p_device_hash: deviceHash,
      p_ip_hash: ipHash,
      p_expires_at: expiresAt,
    });
    if (error?.code === "23505") continue;
    if (error?.code === "P0001") return json({ error: error.message }, 429);
    if (error || typeof pendingId !== "string") {
      console.error("Could not create pending WhatsApp login.", error);
      return json({ error: "Could not start WhatsApp login. Try again shortly." }, 500);
    }

    return json({
      pendingLoginId: pendingId,
      code,
      expiresAt,
      waLink: `https://wa.me/${businessNumber}?text=${encodeURIComponent(`Login code: ${code}`)}`,
    });
  }

  return json({ error: "Could not generate a unique login code. Try again." }, 503);
});
