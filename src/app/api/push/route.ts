import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { sendPushToUserDevices } from "@/lib/send-push";

const Input = z.object({
  userId: z.string().uuid(),
  title: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(500),
  url: z.string().min(1).max(2048).refine((value) => {
    if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return false;
    try {
      return new URL(value, "https://fetcha.invalid").origin === "https://fetcha.invalid";
    } catch {
      return false;
    }
  }, "URL must be a same-origin path."),
});

export const runtime = "nodejs";

function isAuthorized(request: Request, secret: string) {
  const match = request.headers.get("authorization")?.match(/^Bearer (.+)$/);
  if (!match) return false;
  const provided = Buffer.from(match[1]);
  const expected = Buffer.from(secret);
  if (provided.length !== expected.length) return false;
  return timingSafeEqual(provided, expected);
}

export async function POST(request: Request) {
  const secret = process.env.PUSH_SECRET;
  if (!secret || secret.length < 32) return Response.json({ error: "Push API is not configured with a sufficiently long secret." }, { status: 503 });
  if (!isAuthorized(request, secret)) return Response.json({ error: "Unauthorized." }, { status: 401 });
  const parsed = Input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid push notification request." }, { status: 400 });

  try {
    const result = await sendPushToUserDevices(parsed.data.userId, parsed.data);
    if (result.total === 0) {
      return Response.json({
        error: "No push subscriptions or Firebase tokens are registered for this user.",
        ...result,
      }, { status: 409 });
    }
    if (result.sent === 0) {
      return Response.json({ error: "No push notification was accepted for delivery.", ...result }, { status: 502 });
    }
    return Response.json(result);
  } catch (error) {
    console.error("Server-to-server Firebase push delivery failed.", {
      userId: parsed.data.userId,
      error: error instanceof Error ? error.message : String(error),
    });
    return Response.json({ error: "Push notification could not be sent." }, { status: 502 });
  }
}
