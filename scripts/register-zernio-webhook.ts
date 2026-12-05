import "dotenv/config";

const base = (process.env.ZERNIO_BASE_URL ?? "https://zernio.com/api/v1").replace(/\/$/, "");
const key = process.env.ZERNIO_API_KEY;
const secret = process.env.ZERNIO_WEBHOOK_SECRET;
const appUrl = process.env.NEXT_PUBLIC_APP_URL;

if (!key || !secret || !appUrl) throw new Error("Set ZERNIO_API_KEY, ZERNIO_WEBHOOK_SECRET, and NEXT_PUBLIC_APP_URL first.");
const headers = { Authorization: `Bearer ${key}`, "Content-Type": "application/json" };

async function post(path: string, body: unknown) {
  const response = await fetch(`${base}${path}`, { method: "POST", headers, body: JSON.stringify(body) });
  const text = await response.text();
  if (!response.ok) throw new Error(`Zernio ${path} failed (${response.status}): ${text.slice(0, 500)}`);
  return text ? JSON.parse(text) as { data?: { webhook?: { _id?: string }; _id?: string }; webhook?: { _id?: string } } : {};
}

const result = await post("/webhooks/settings", {
  name: "Freshamade",
  url: `${appUrl.replace(/\/$/, "")}/api/webhooks/whatsapp`,
  secret,
  events: ["message.received", "message.delivered", "message.read"],
});
const id = result.data?.webhook?._id ?? result.data?._id ?? result.webhook?._id;
if (!id) throw new Error("Zernio did not return a webhook ID; inspect the response and register the test manually.");
await post("/webhooks/test", { webhookId: id });
console.log(`Registered and tested Zernio webhook ${id}.`);
