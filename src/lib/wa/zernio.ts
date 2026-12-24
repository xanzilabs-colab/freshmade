import "server-only";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { e164ToWaDigits, waDigitsToE164 } from "../phone";
import { getZernioWhatsAppAccountId, zernioApiBaseUrl, zernioRequest, type ZernioResponseLogOptions } from "./zernio-client";
import type { WaOut, WaProvider } from "./types";

type ZernioMessageResult = { data?: { conversationId?: string; messageId?: string } };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseMessageResult(value: unknown): ZernioMessageResult {
  if (!isRecord(value)) throw new Error("Zernio returned an unexpected message response.");
  if (value.data === undefined) return {};
  if (!isRecord(value.data)) throw new Error("Zernio returned an unexpected message response.");
  return {
    data: {
      ...(typeof value.data.conversationId === "string" ? { conversationId: value.data.conversationId } : {}),
      ...(typeof value.data.messageId === "string" ? { messageId: value.data.messageId } : {}),
    },
  };
}

async function post(
  path: string,
  payload: unknown,
  idempotencyKey?: string,
  logOptions: ZernioResponseLogOptions = {},
): Promise<ZernioMessageResult> {
  const result = await zernioRequest(path, {
    ...logOptions,
    method: "POST",
    body: payload,
    idempotencyKey: idempotencyKey ?? randomUUID(),
  });
  return parseMessageResult(result);
}

function outBody(message: WaOut) {
  if (message.type === "text") return { message: message.body };
  if (message.type === "image") return { attachmentUrl: message.url, attachmentType: "image", message: message.caption ?? "" };
  if (message.type === "list") return { interactive: { type: "list", body: { text: message.body }, action: { button: message.button.slice(0, 20), sections: message.sections.map((section) => ({ title: section.title.slice(0, 24), rows: section.rows.slice(0, 10).map((row) => ({ id: row.id, title: row.title.slice(0, 24), ...(row.description ? { description: row.description.slice(0, 72) } : {}) })) })) } } };
  return {
    message: message.body,
    ...(message.headerImageUrl ? { attachmentUrl: message.headerImageUrl, attachmentType: "image" } : {}),
    buttons: message.buttons.slice(0, 3).map((button) => ({ type: "postback", title: button.title.slice(0, 20), payload: button.id })),
  };
}

export const zernioProvider: WaProvider = {
  async send(to, message, idempotencyKey) {
    const loginCode = message.type === "text"
      ? /\b(?:(?:sign-in|login|verification)\s+)?code(?:\s+is|:)\s*(\d{6})\b/i.exec(message.body)?.[1]
      : undefined;
    const logOptions = loginCode ? { logResponseBody: true, redactValues: [loginCode] } : {};
    // Zernio conversation IDs must be persisted when templates open the conversation.
    const { supabaseAdmin } = await import("../supabase/admin");
    const { data: contact, error } = await supabaseAdmin().from("wa_contacts").select("conversation_id").eq("phone_e164", to).maybeSingle();
    if (error) throw error;
    if (!contact?.conversation_id) throw new Error(`No Zernio conversation is open for ${to}.`);
    const accountId = await getZernioWhatsAppAccountId(logOptions);
    const result = await post(`/inbox/conversations/${contact.conversation_id}/messages`, { accountId, ...outBody(message) }, idempotencyKey, logOptions);
    if (!result.data?.messageId) throw new Error("Zernio sent the message but did not return a message ID.");
    return { id: result.data.messageId };
  },
  async sendTemplate(to, template, idempotencyKey) {
    const logOptions = template.name === "login_code"
      ? { logResponseBody: true, redactValues: template.vars }
      : {};
    const accountId = await getZernioWhatsAppAccountId(logOptions);
    const result = await post("/inbox/conversations", {
      accountId,
      participantId: e164ToWaDigits(to),
      templateName: template.name,
      templateLanguage: template.lang,
      templateParams: template.vars,
    }, idempotencyKey, logOptions);
    if (!result.data?.conversationId) throw new Error("Zernio did not return a conversation ID for the template message.");
    const { supabaseAdmin } = await import("../supabase/admin");
    const { error } = await supabaseAdmin().from("wa_contacts").upsert(
      { phone_e164: to, conversation_id: result.data.conversationId }, { onConflict: "phone_e164" },
    );
    if (error) throw error;
    if (!result.data.messageId) throw new Error("Zernio sent the template but did not return a message ID.");
    return { id: result.data.messageId };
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
    if (message.platform !== "whatsapp") return [];
    const sender = (message.sender ?? {}) as Record<string, unknown>;
    const meta = (message.metadata ?? event.metadata ?? {}) as Record<string, unknown>;
    const rawPhone = sender.phoneNumber;
    if (typeof rawPhone !== "string" || !rawPhone) {
      console.error("Zernio inbound WhatsApp message has no phoneNumber; business-scoped IDs cannot be used as phone numbers.");
      return [];
    }
    const phone = rawPhone.replace(/[^\d+]/g, "");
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
    const attachmentMime = typeof attachment?.mimeType === "string"
      ? attachment.mimeType.split(";")[0].trim().toLowerCase()
      : undefined;
    const attachmentType = typeof attachment?.type === "string" ? attachment.type.toLowerCase() : undefined;
    const attachmentUrl = typeof attachment?.url === "string" ? attachment.url : undefined;
    const timestamp = Math.floor(Date.parse(String(event.timestamp ?? message.sentAt ?? "")) / 1000);
    if (!Number.isFinite(timestamp)) throw new Error("Zernio message is missing a valid timestamp.");
    const isImageAttachment = attachmentType === "image" || attachmentMime?.startsWith("image/");
    const isDocumentAttachment = ["document", "file", "pdf"].includes(attachmentType ?? "")
      || attachmentMime === "application/pdf"
      || Boolean(attachmentUrl);
    const kind = interactiveId
      ? (meta.interactiveType === "list_reply" ? "list" : "button")
      : location
        ? "location"
        : isImageAttachment
          ? "image"
          : isDocumentAttachment
            ? "document"
            : text
              ? "text"
              : "other";
    return [{
      messageId: id,
      from: e164,
      conversationId: typeof message.conversationId === "string" ? message.conversationId : undefined,
      timestamp,
      kind,
      ...(text ? { text } : {}),
      ...(interactiveId ? { replyId: interactiveId } : {}),
      ...((kind === "image" || kind === "document") && attachment ? {
        mediaUrl: attachmentUrl,
        mime: attachmentMime,
        caption: text,
      } : {}),
      ...(kind === "location" && location ? { location: { lat: Number(location.latitude ?? location.lat), lng: Number(location.longitude ?? location.lng ?? location.lon), address: location.address } } : {}),
    }];
  },
  async downloadMedia(message) {
    if (!message.mediaUrl) throw new Error("Zernio media message did not include a media URL.");
    const apiBase = new URL(zernioApiBaseUrl());
    const apiPrefix = apiBase.pathname.replace(/\/v1\/?$/, "");
    const mediaPath = message.mediaUrl.startsWith("/v1/")
      ? `${apiPrefix}${message.mediaUrl}`
      : message.mediaUrl;
    const url = new URL(mediaPath, apiBase.origin);
    if (url.origin !== apiBase.origin || !url.pathname.startsWith(`${apiPrefix}/v1/whatsapp/media/`)) {
      throw new Error("Zernio returned an invalid WhatsApp media URL.");
    }
    const apiKey = process.env.ZERNIO_API_KEY;
    if (!apiKey) throw new Error("ZERNIO_API_KEY must be configured.");
    const response = await fetch(url, { headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(15000) });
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
    const responseMime = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
    return { buffer: Buffer.concat(chunks, size), mime: responseMime ?? message.mime ?? "image/jpeg" };
  },
};
