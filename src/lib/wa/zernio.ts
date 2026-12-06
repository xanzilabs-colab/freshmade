import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { e164ToWaDigits, waDigitsToE164 } from "../phone";
import type { WaOut, WaProvider } from "./types";

const baseUrl = () => (process.env.ZERNIO_BASE_URL ?? "https://zernio.com/api/v1").replace(/\/$/, "");
const accountId = () => process.env.ZERNIO_ACCOUNT_ID;

async function post(path: string, payload: unknown) {
  if (!process.env.ZERNIO_API_KEY || !accountId()) throw new Error("Zernio API key and account ID must be configured.");
  const response = await fetch(`${baseUrl()}${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.ZERNIO_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10_000),
  });
  const result = await response.text();
  if (!response.ok) throw new Error(`Zernio returned ${response.status}: ${result.slice(0, 400)}`);
  return result ? JSON.parse(result) as { data?: { conversationId?: string; messageId?: string } } : {};
}

function outBody(message: WaOut) {
  if (message.type === "text") return { message: message.body };
  if (message.type === "image") return { attachmentUrl: message.url, message: message.caption ?? "" };
  if (message.type === "list") return { interactive: { type: "list", body: { text: message.body }, action: { button: message.button.slice(0, 20), sections: message.sections.map((section) => ({ title: section.title.slice(0, 24), rows: section.rows.slice(0, 10).map((row) => ({ id: row.id, title: row.title.slice(0, 24), ...(row.description ? { description: row.description.slice(0, 72) } : {}) })) })) } } };
  return { interactive: { type: "button", ...(message.headerImageUrl ? { header: { type: "image", image: { link: message.headerImageUrl } } } : {}), body: { text: message.body }, ...(message.footer ? { footer: { text: message.footer } } : {}),
    action: { buttons: message.buttons.slice(0, 3).map((button) => ({ type: "reply", reply: { id: button.id, title: button.title.slice(0, 20) } })) } } };
}

export const zernioProvider: WaProvider = {
  async send(to, message) {
    // Zernio conversation IDs must be persisted when templates open the conversation.
    const { supabaseAdmin } = await import("../supabase/admin");
    const { data: contact } = await supabaseAdmin().from("wa_contacts").select("conversation_id").eq("phone_e164", to).maybeSingle();
    if (!contact?.conversation_id) throw new Error(`No Zernio conversation is open for ${to}.`);
    const result = await post(`/inbox/conversations/${contact.conversation_id}/messages`, { accountId: accountId(), ...outBody(message) });
    return { id: result.data?.messageId ?? "" };
  },
  async sendTemplate(to, template) {
    const result = await post("/inbox/conversations", {
      accountId: accountId(),
      participantId: e164ToWaDigits(to),
      templateName: template.name,
      templateLanguage: template.lang,
      templateParams: template.vars,
    });
    if (result.data?.conversationId) {
      const { supabaseAdmin } = await import("../supabase/admin");
      const { error } = await supabaseAdmin().from("wa_contacts").upsert(
        { phone_e164: to, conversation_id: result.data.conversationId }, { onConflict: "phone_e164" },
      );
      if (error) throw error;
    }
    return { id: result.data?.messageId ?? result.data?.conversationId ?? "" };
  },
  verifySignature(raw, headers) {
    const secret = process.env.ZERNIO_WEBHOOK_SECRET;
    const signature = headers.get("x-zernio-signature") ?? "";
    if (!secret || !signature) return false;
    const expected = createHmac("sha256", secret).update(raw).digest("hex");
    const actual = Buffer.from(signature);
    const wanted = Buffer.from(expected);
    return actual.length === wanted.length && timingSafeEqual(actual, wanted);
  },
  parseWebhook(raw) {
    const event = JSON.parse(raw) as Record<string, unknown>;
    if (event.event !== "message.received") return [];
    const message = (event.message ?? {}) as Record<string, unknown>;
    const sender = (message.sender ?? {}) as Record<string, unknown>;
    const meta = (message.metadata ?? event.metadata ?? {}) as Record<string, unknown>;
    const rawPhone = sender.phoneNumber ?? sender.phone ?? sender.platformId ?? sender.id;
    if (!rawPhone) {
      console.error("Zernio inbound message has no sender phone number.");
      return [];
    }
    const phone = String(rawPhone).replace(/[^\d+]/g, "");
    const e164 = /^\+/.test(phone) ? phone : waDigitsToE164(phone);
    if (!/^\+\d{8,15}$/.test(e164)) {
      console.error("Zernio message did not include a usable phone-number identity.");
      return [];
    }
    const text = typeof message.text === "string" ? message.text : undefined;
    const interactiveId = typeof meta.interactiveId === "string" ? meta.interactiveId : undefined;
    const location = (meta.location ?? message.location) as { latitude?: number; longitude?: number; lat?: number; lng?: number; lon?: number; address?: string } | undefined;
    const attachment = Array.isArray(message.attachments) ? message.attachments[0] as Record<string, unknown> | undefined : undefined;
    const id = String(message.platformMessageId ?? message.id ?? "");
    if (!id) throw new Error("Zernio message is missing its provider message ID.");
    const attachmentMime = typeof attachment?.mimeType === "string" ? attachment.mimeType : undefined;
    const kind = interactiveId ? (meta.interactiveType === "list_reply" ? "list" : "button") : location ? "location" : attachment ? (attachmentMime === "application/pdf" ? "document" : "image") : text ? "text" : "other";
    return [{
      messageId: id,
      from: e164,
      conversationId: typeof message.conversationId === "string" ? message.conversationId : undefined,
      timestamp: Math.floor(Date.parse(String(event.timestamp ?? "")) / 1000) || Math.floor(Date.now() / 1000),
      kind,
      ...(text ? { text } : {}),
      ...(interactiveId ? { replyId: interactiveId } : {}),
      ...((kind === "image" || kind === "document") && attachment ? {
        mediaUrl: typeof attachment.url === "string" ? attachment.url : undefined,
        mime: typeof attachment.mimeType === "string" ? attachment.mimeType : undefined,
        caption: text,
      } : {}),
      ...(kind === "location" && location ? { location: { lat: Number(location.latitude ?? location.lat), lng: Number(location.longitude ?? location.lng ?? location.lon), address: location.address } } : {}),
    }];
  },
  async downloadMedia(message) {
    if (!message.mediaUrl) throw new Error("Zernio media message did not include a media URL.");
    const url = message.mediaUrl.startsWith("http") ? message.mediaUrl : `${baseUrl().replace(/\/v1$/, "")}${message.mediaUrl}`;
    const response = await fetch(url, { headers: { Authorization: `Bearer ${process.env.ZERNIO_API_KEY}` }, signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error(`Zernio media download returned ${response.status}.`);
    const maxBytes = 8 * 1024 * 1024;
    const contentLength = Number(response.headers.get("content-length"));
    if (Number.isFinite(contentLength) && contentLength > maxBytes) throw new Error("Zernio media file exceeds the 8 MB limit.");
    if (!response.body) throw new Error("Zernio media response did not include a file body.");
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new Error("Zernio media file exceeds the 8 MB limit.");
      }
      chunks.push(value);
    }
    return { buffer: Buffer.concat(chunks, size), mime: response.headers.get("content-type") ?? message.mime ?? "image/jpeg" };
  },
};
