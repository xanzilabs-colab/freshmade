import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getMessaging } from "firebase-admin/messaging";
import { z } from "zod";

const ServiceAccount = z.object({
  project_id: z.string().min(1),
  client_email: z.string().email(),
  private_key: z.string().min(1),
});

type FcmPayload = { title: string; body: string; url: string };

export function isFcmConfigured() {
  const raw = process.env.FCM_SERVICE_ACCOUNT_JSON?.trim();
  if (!raw) return false;
  try {
    return ServiceAccount.safeParse(JSON.parse(raw)).success;
  } catch (error) {
    console.error("FCM_SERVICE_ACCOUNT_JSON is not valid JSON.", error);
    return false;
  }
}

function getFirebaseApp() {
  const raw = process.env.FCM_SERVICE_ACCOUNT_JSON;
  if (!raw) throw new Error("FCM_SERVICE_ACCOUNT_JSON is not configured.");
  const account = ServiceAccount.parse(JSON.parse(raw));
  const existing = getApps().find((app) => app.name === "fetcha-notifications");
  if (existing) return existing;
  return initializeApp({
    credential: cert({
      projectId: account.project_id,
      clientEmail: account.client_email,
      privateKey: account.private_key,
    }),
    projectId: account.project_id,
  }, "fetcha-notifications");
}

export async function sendFcmNotification(token: string, payload: FcmPayload) {
  return getMessaging(getFirebaseApp()).send({
    token,
    notification: { title: payload.title, body: payload.body },
    data: { url: payload.url },
    android: { priority: "high" },
  });
}

export function isInvalidFcmToken(error: unknown) {
  if (typeof error !== "object" || error === null || !("code" in error)) return false;
  return error.code === "messaging/registration-token-not-registered"
    || error.code === "messaging/invalid-registration-token";
}
