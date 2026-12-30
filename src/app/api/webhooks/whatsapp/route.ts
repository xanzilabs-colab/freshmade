import { after } from "next/server";
import { zernioProvider } from "@/lib/wa/zernio";
import { handleInbound } from "@/lib/wa/bot/engine";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function POST(request: Request) {
  const raw = await request.text();
  if (!zernioProvider.verifySignature(raw, request.headers)) return new Response("bad signature", { status: 400 });
  let messages;
  try {
    messages = zernioProvider.parseWebhook(raw);
  } catch (error) {
    console.error("Could not parse Zernio webhook.", error);
    return new Response("invalid payload", { status: 400 });
  }
  console.info("Accepted Zernio WhatsApp webhook.", { messageCount: messages.length });
  after(async () => {
    for (const message of messages) {
      try {
        await handleInbound(message);
      } catch (error) {
        console.error("Fetcha WhatsApp processing failed.", error);
      }
    }
  });
  return new Response("ok", { status: 200 });
}
