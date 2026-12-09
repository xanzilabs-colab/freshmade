import { config } from "dotenv";
import { getZernioWhatsAppAccountId, zernioRequest } from "../src/lib/wa/zernio-client";

config({ path: [".env.local", ".env"] });

const secret = process.env.ZERNIO_WEBHOOK_SECRET;
const appUrl = process.env.NEXT_PUBLIC_APP_URL;
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function main() {
  if (!secret || !appUrl || !supabaseUrl) throw new Error("Set ZERNIO_WEBHOOK_SECRET, NEXT_PUBLIC_APP_URL and NEXT_PUBLIC_SUPABASE_URL first.");

  const url = new URL("/functions/v1/zernio-whatsapp-webhook", supabaseUrl).toString();
  const previousUrl = new URL("/api/webhooks/whatsapp", appUrl).toString();
  const accountId = await getZernioWhatsAppAccountId();
  const list = await zernioRequest("/webhooks/settings");
  if (!isRecord(list) || !Array.isArray(list.webhooks)) {
    throw new Error("Zernio returned an unexpected webhook-list response.");
  }
  const webhooks = list.webhooks;
  const existing = webhooks.find((webhook) => isRecord(webhook) && (webhook.url === url || webhook.url === previousUrl));
  const existingId = isRecord(existing) ? existing._id ?? existing.id ?? existing.webhookId : undefined;
  const configuration = {
    name: "FreshMade",
    url,
    secret,
    events: ["message.received"],
    accountIds: [accountId],
    isActive: true,
  };

  const result = typeof existingId === "string" && existingId
    ? await zernioRequest("/webhooks/settings", {
      method: "PUT",
      body: { webhookId: existingId, ...configuration },
    })
    : await zernioRequest("/webhooks/settings", { method: "POST", body: configuration });
  const webhook = isRecord(result) && isRecord(result.webhook) ? result.webhook : undefined;
  const id = existingId ?? webhook?._id ?? webhook?.id ?? webhook?.webhookId;
  if (typeof id !== "string" || !id) throw new Error("Zernio did not return a webhook ID.");
  await zernioRequest("/webhooks/test", { method: "POST", body: { webhookId: id } });
  console.log(`Registered and tested Zernio webhook ${id}.`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
