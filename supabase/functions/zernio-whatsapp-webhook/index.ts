import { createClient } from "npm:@supabase/supabase-js@2";
import { hmacSha256Hex, isWhatsAppBotCommand, matchWhatsAppLoginCode, normalizeSouthAfricanWhatsAppNumber, verifyZernioWebhookSignature } from "../../../src/lib/whatsapp-login.ts";

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function reply(phone: string, conversationId: string | undefined, body: string, messageId: string) {
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const apiKey = Deno.env.get("ZERNIO_API_KEY");
  if (!url || !serviceKey || !apiKey) throw new Error("WhatsApp webhook server configuration is incomplete.");
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  let activeConversation = conversationId;
  if (activeConversation) {
    const { error } = await admin.from("wa_contacts").upsert({
      phone_e164: phone,
      conversation_id: activeConversation,
      last_inbound_at: new Date().toISOString(),
    }, { onConflict: "phone_e164" });
    if (error) throw error;
  } else {
    const { data, error } = await admin.from("wa_contacts").select("conversation_id").eq("phone_e164", phone).maybeSingle();
    if (error) throw error;
    activeConversation = data?.conversation_id ?? undefined;
  }
  if (!activeConversation) throw new Error("Zernio did not provide an active conversation for this WhatsApp message.");

  let accountId = Deno.env.get("ZERNIO_WHATSAPP_ACCOUNT_ID");
  if (!accountId) {
    const accountsResponse = await fetch("https://zernio.com/api/v1/accounts?platform=whatsapp&status=connected", {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!accountsResponse.ok) throw new Error(`Could not load the connected Zernio account (${accountsResponse.status}).`);
    const accounts = await accountsResponse.json() as { accounts?: JsonRecord[] };
    const connected = (accounts.accounts ?? []).filter((item) => item.platform === "whatsapp");
    if (connected.length !== 1) throw new Error("Zernio must have exactly one connected WhatsApp account.");
    const id = connected[0]._id ?? connected[0].id ?? connected[0].accountId;
    if (typeof id !== "string" || !id) throw new Error("Zernio's WhatsApp account has no ID.");
    accountId = id;
  }

  const response = await fetch(`https://zernio.com/api/v1/inbox/conversations/${encodeURIComponent(activeConversation)}/messages`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "Idempotency-Key": `${messageId}:whatsapp-login`,
    },
    body: JSON.stringify({ accountId, message: body }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Zernio could not send the WhatsApp login reply (${response.status}).`);
}

async function finishForUser(admin: ReturnType<typeof createClient>, pending: JsonRecord, userId: string, name: string | null) {
  const requesterId = String(pending.requested_by_user_id);
  if (requesterId !== userId) {
    const { error } = await admin.rpc("merge_customers", { p_from: requesterId, p_to: userId });
    if (error) throw error;
  }
  const { error: profileError } = await admin.from("profiles").update({
    ...(name ? { full_name: name } : {}),
    phone_e164: pending.phone_e164,
    phone_verified: true,
    is_guest: false,
  }).eq("id", userId).eq("role", "customer");
  if (profileError) throw profileError;
  const completedAt = new Date();
  const { data: updated, error } = await admin.from("pending_logins").update({
    status: "completed",
    verified_user_id: userId,
    full_name: name,
    completed_at: completedAt.toISOString(),
    expires_at: new Date(completedAt.getTime() + 10 * 60_000).toISOString(),
  }).eq("id", pending.id).eq("status", "verified").select("id").maybeSingle();
  if (error) throw error;
  if (!updated) {
    const { data: current, error: currentError } = await admin.from("pending_logins")
      .select("status,verified_user_id").eq("id", pending.id).maybeSingle();
    if (currentError) throw currentError;
    if (current?.status !== "completed" || current.verified_user_id !== userId) throw new Error("This WhatsApp login is no longer available.");
  }
  const { error: contactError } = await admin.from("wa_contacts").upsert({
    phone_e164: pending.phone_e164,
    user_id: userId,
    last_inbound_at: new Date().toISOString(),
  }, { onConflict: "phone_e164" });
  if (contactError) throw contactError;
}

async function completeKnownUser(admin: ReturnType<typeof createClient>, pending: JsonRecord, profile: JsonRecord) {
  if (profile.role !== "customer" || profile.phone_verified !== true) {
    const { error: failError } = await admin.from("pending_logins").update({ status: "failed" }).eq("id", pending.id).eq("status", "verified");
    if (failError) throw failError;
    return null;
  }
  const userId = String(profile.id);
  const { data: authUser, error: authError } = await admin.auth.admin.getUserById(userId);
  if (authError || !authUser.user) throw authError ?? new Error("Could not load the linked customer account.");
  if (!authUser.user.email) {
    const email = `c${String(profile.phone_e164 ?? "").replace(/\D/g, "")}@customers.freshamade.co.za`;
    const { error: emailError } = await admin.auth.admin.updateUserById(userId, { email, email_confirm: true });
    if (emailError) throw emailError;
  }
  const name = typeof profile.full_name === "string" && profile.full_name.trim() ? profile.full_name.trim() : null;
  await finishForUser(admin, pending, userId, name);
  return { userId, name: name ?? "" };
}

async function handleLoginCode(admin: ReturnType<typeof createClient>, phone: string, code: string, input: {
  messageId: string;
  conversationId?: string;
}) {
  const pepper = Deno.env.get("WHATSAPP_LOGIN_CODE_SECRET");
  if (!pepper || pepper.length < 32) throw new Error("WhatsApp login code secret is not configured.");
  const codeHash = await hmacSha256Hex(`code:${code}`, pepper);
  const { data: candidate, error: candidateError } = await admin.from("pending_logins")
    .select("id,requested_by_user_id,verified_user_id,code_hash,status,phone_e164,full_name,expires_at,created_at")
    .eq("code_hash", codeHash).maybeSingle();
  if (candidateError) throw candidateError;
  if (candidate?.status === "verified" && candidate.phone_e164 === phone && Date.parse(String(candidate.expires_at)) > Date.now()) {
    await reply(phone, input.conversationId, "You're linked! Reply with your first name to finish setting up.", input.messageId);
    return true;
  }

  const { data: allowed, error: attemptError } = await admin.rpc("record_whatsapp_login_attempt", { p_phone_e164: phone });
  if (attemptError) throw attemptError;
  if (allowed !== true) {
    await reply(phone, input.conversationId, "Too many login-code attempts. Wait an hour and start again in Fetcha.", input.messageId);
    return true;
  }
  if (!candidate || candidate.status !== "waiting" || Date.parse(String(candidate.expires_at)) <= Date.now()) {
    await reply(phone, input.conversationId, "That login code is invalid or expired. Go back to Fetcha and start again.", input.messageId);
    return true;
  }

  const { data: pending, error: claimError } = await admin.from("pending_logins").update({
    status: "verified",
    phone_e164: phone,
  }).eq("id", candidate.id).eq("status", "waiting").gt("expires_at", new Date().toISOString())
    .select("id,requested_by_user_id,phone_e164,expires_at").maybeSingle();
  if (claimError) throw claimError;
  if (!pending) {
    await reply(phone, input.conversationId, "That login code is invalid or expired. Go back to Fetcha and start again.", input.messageId);
    return true;
  }

  const { data: profile, error: profileError } = await admin.from("profiles")
    .select("id,role,phone_verified,full_name,phone_e164").eq("phone_e164", phone).maybeSingle();
  if (profileError) throw profileError;
  if (profile) {
    const known = await completeKnownUser(admin, pending, profile);
    if (!known) {
      await reply(phone, input.conversationId, "This number cannot be used for customer sign-in. Contact Fetcha support.", input.messageId);
      return true;
    }
    const appLink = new URL("/orders", Deno.env.get("NEXT_PUBLIC_APP_URL")!).toString();
    await reply(phone, input.conversationId, `Welcome back${known.name ? `, ${known.name}` : ""}! You're logged in. Return to Fetcha: ${appLink}`, input.messageId);
    return true;
  }

  await reply(phone, input.conversationId, "You're linked! Reply with your first name to finish setting up.", input.messageId);
  return true;
}

async function handleName(admin: ReturnType<typeof createClient>, phone: string, name: string, input: {
  messageId: string;
  conversationId?: string;
}) {
  const { data: pending, error } = await admin.from("pending_logins")
    .select("id,requested_by_user_id,phone_e164,status,expires_at")
    .eq("phone_e164", phone).eq("status", "verified").gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw error;
  if (!pending) return false;

  const cleanedName = name.trim().replace(/\s+/g, " ");
  if (cleanedName.length < 2 || cleanedName.length > 80 || /[\u0000-\u001f]/.test(cleanedName)) {
    await reply(phone, input.conversationId, "Please reply with your name (2 to 80 characters) to finish linking.", input.messageId);
    return true;
  }

  const { data: existing, error: existingError } = await admin.from("profiles")
    .select("id,role,phone_verified,full_name,phone_e164").eq("phone_e164", phone).maybeSingle();
  if (existingError) throw existingError;
  if (existing) {
    const known = await completeKnownUser(admin, pending, existing);
    if (!known) {
      await reply(phone, input.conversationId, "This number cannot be used for customer sign-in. Contact Fetcha support.", input.messageId);
      return true;
    }
    const appLink = new URL("/orders", Deno.env.get("NEXT_PUBLIC_APP_URL")!).toString();
    await reply(phone, input.conversationId, `Welcome back${known.name ? `, ${known.name}` : ""}! You're logged in. Return to Fetcha: ${appLink}`, input.messageId);
    return true;
  }

  const { data: owner, error: ownerError } = await admin.from("profiles")
    .select("id,role,is_guest,phone_e164").eq("id", pending.requested_by_user_id).maybeSingle();
  if (ownerError) throw ownerError;
  if (!owner || owner.role !== "customer" || (owner.phone_e164 && owner.phone_e164 !== phone)) {
    const { error: failError } = await admin.from("pending_logins").update({ status: "failed" }).eq("id", pending.id).eq("status", "verified");
    if (failError) throw failError;
    await reply(phone, input.conversationId, "We couldn't link this number to the current account. Sign in again and retry from Fetcha.", input.messageId);
    return true;
  }

  let userId = owner.id as string;
  if (owner.is_guest) {
    const syntheticEmail = `c${phone.replace(/\D/g, "")}@customers.freshamade.co.za`;
    const password = Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, "0")).join("");
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email: syntheticEmail,
      password,
      email_confirm: true,
      phone,
      phone_confirm: true,
      user_metadata: { full_name: cleanedName },
    });
    if (createError || !created.user) {
      const { data: racedProfile, error: raceError } = await admin.from("profiles")
        .select("id,role,phone_verified,full_name,phone_e164").eq("phone_e164", phone).maybeSingle();
      if (raceError) throw raceError;
      if (!racedProfile || racedProfile.role !== "customer" || racedProfile.phone_verified !== true) throw createError ?? new Error("Could not create the customer account.");
      const known = await completeKnownUser(admin, pending, racedProfile);
      if (!known) throw new Error("Could not complete the customer account.");
      const appLink = new URL("/orders", Deno.env.get("NEXT_PUBLIC_APP_URL")!).toString();
      await reply(phone, input.conversationId, `Welcome back${known.name ? `, ${known.name}` : ""}! You're logged in. Return to Fetcha: ${appLink}`, input.messageId);
      return true;
    }
    userId = created.user.id;
    const { error: profileError } = await admin.from("profiles").update({
      role: "customer",
      full_name: cleanedName,
      phone_e164: phone,
      phone_verified: true,
      is_guest: false,
    }).eq("id", userId);
    if (profileError) throw profileError;
  } else {
    const { error: updateError } = await admin.from("profiles").update({
      full_name: cleanedName,
      phone_e164: phone,
      phone_verified: true,
      is_guest: false,
    }).eq("id", userId).eq("role", "customer");
    if (updateError) throw updateError;
  }

  await finishForUser(admin, pending, userId, cleanedName);
  const appLink = new URL("/orders", Deno.env.get("NEXT_PUBLIC_APP_URL")!).toString();
  await reply(phone, input.conversationId, `Thanks ${cleanedName}! Head back to Fetcha: ${appLink}`, input.messageId);
  return true;
}

async function forwardToApp(raw: string, signature: string) {
  const appUrl = Deno.env.get("NEXT_PUBLIC_APP_URL");
  if (!appUrl) throw new Error("NEXT_PUBLIC_APP_URL is required to forward regular WhatsApp messages.");
  const response = await fetch(new URL("/api/webhooks/whatsapp", appUrl), {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-zernio-signature": signature },
    body: raw,
  });
  if (!response.ok) throw new Error(`Fetcha WhatsApp handler returned ${response.status}.`);
  console.info("Forwarded Zernio WhatsApp webhook to the app.", { status: response.status });
  return new Response("ok", { status: 200 });
}

async function forwardBotCommand(raw: string, signature: string) {
  try { return await forwardToApp(raw, signature); }
  catch (error) {
    console.error("Could not forward a WhatsApp bot command.", error);
    return new Response("webhook forwarding failed", { status: 502 });
  }
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return new Response("method not allowed", { status: 405 });
  const raw = await request.text();
  const signature = request.headers.get("x-zernio-signature") ?? "";
  const webhookSecret = Deno.env.get("ZERNIO_WEBHOOK_SECRET");
  if (!await verifyZernioWebhookSignature(raw, signature, webhookSecret)) {
    return new Response("bad signature", { status: 401 });
  }

  let event: unknown;
  try {
    event = JSON.parse(raw);
  } catch {
    return new Response("invalid payload", { status: 400 });
  }
  if (!isRecord(event) || event.event !== "message.received" || !isRecord(event.message) || event.message.platform !== "whatsapp") {
    try { return await forwardToApp(raw, signature); }
    catch (error) {
      console.error("Could not forward Zernio webhook.", error);
      return new Response("webhook forwarding failed", { status: 502 });
    }
  }

  const message = event.message;
  const sender = isRecord(message.sender) ? message.sender : {};
  const messageId = typeof message.platformMessageId === "string" ? message.platformMessageId : typeof message.id === "string" ? message.id : "";
  const conversationId = typeof message.conversationId === "string" ? message.conversationId : undefined;
  const messageText = [message.text, message.body, message.content]
    .find((value): value is string => typeof value === "string") ?? "";
  const text = messageText.trim();
  const code = matchWhatsAppLoginCode(text);
  if (!messageId) {
    try { return await forwardToApp(raw, signature); }
    catch (error) {
      console.error("Could not forward unrecognized Zernio webhook.", error);
      return new Response("webhook forwarding failed", { status: 502 });
    }
  }
  if (isWhatsAppBotCommand(text) && typeof sender.phoneNumber === "string" && sender.phoneNumber.trim()) {
    return forwardBotCommand(raw, signature);
  }

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return new Response("webhook server configuration missing", { status: 503 });
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  let phone = normalizeSouthAfricanWhatsAppNumber(
    typeof sender.phoneNumber === "string" ? sender.phoneNumber : typeof sender.id === "string" ? sender.id : "",
  );
  if (!phone && conversationId) {
    const { data: contacts, error: contactError } = await admin.from("wa_contacts")
      .select("phone_e164")
      .eq("conversation_id", conversationId)
      .limit(2);
    if (contactError) {
      console.error("Could not resolve a WhatsApp sender from its conversation.", contactError);
      return new Response("webhook processing failed", { status: 500 });
    }
    const phoneMatches = [...new Set((contacts ?? [])
      .map((contact) => normalizeSouthAfricanWhatsAppNumber(contact.phone_e164))
      .filter((value): value is string => Boolean(value)))];
    if (phoneMatches.length === 1) phone = phoneMatches[0] ?? null;
    else if (phoneMatches.length > 1) console.error("Zernio conversation maps to multiple WhatsApp phone numbers.");
  }
  if (!phone) {
    try { return await forwardToApp(raw, signature); }
    catch (error) {
      console.error("Could not forward WhatsApp message without a phone-number identity.", error);
      return new Response("webhook forwarding failed", { status: 502 });
    }
  }
  if (isWhatsAppBotCommand(text)) return forwardBotCommand(raw, signature);
  const { data: priorEvent, error: priorError } = await admin.from("whatsapp_login_events")
    .select("provider_message_id").eq("provider_message_id", messageId).maybeSingle();
  if (priorError) {
    console.error("Could not check WhatsApp login event idempotency.", priorError);
    return new Response("webhook processing failed", { status: 500 });
  }
  if (priorEvent) return new Response("ok", { status: 200 });

  try {
    let handled = false;
    if (code || /^login\b/i.test(text)) {
      handled = await handleLoginCode(admin, phone, code ?? "", { messageId, conversationId });
    } else {
      const { data: pending, error } = await admin.from("pending_logins")
        .select("id").eq("phone_e164", phone).eq("status", "verified").gt("expires_at", new Date().toISOString())
        .order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (error) throw error;
      if (pending) handled = await handleName(admin, phone, text, { messageId, conversationId });
    }

    if (!handled) return await forwardToApp(raw, signature);
    const { error: logError } = await admin.from("whatsapp_login_events").insert({
      provider_message_id: messageId,
      phone_e164: phone,
    });
    if (logError && logError.code !== "23505") throw logError;
    return new Response("ok", { status: 200 });
  } catch (error) {
    console.error("WhatsApp guest login processing failed.", { phone, messageId, error });
    return new Response("webhook processing failed", { status: 500 });
  }
});
