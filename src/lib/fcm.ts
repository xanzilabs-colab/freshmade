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
  if (process.env.FIREBASE_PROJECT_ID && process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY) return true;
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
  const individualAccount = process.env.FIREBASE_PROJECT_ID && process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY
    ? {
        project_id: process.env.FIREBASE_PROJECT_ID,
        client_email: process.env.FIREBASE_CLIENT_EMAIL,
        private_key: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, "\n"),
      }
    : null;
  const raw = process.env.FCM_SERVICE_ACCOUNT_JSON;
  if (!individualAccount && !raw) throw new Error("Firebase Admin credentials are not configured.");
  const account = ServiceAccount.parse(individualAccount ?? JSON.parse(raw!));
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

function messageFor(payload: FcmPayload) {
  return {
    notification: { title: payload.title, body: payload.body },
    data: { url: payload.url },
    webpush: {
      notification: { icon: "/icons/fetcha-192.png" },
    },
    android: { priority: "high" as const },
  };
}

export async function sendFcmNotification(token: string, payload: FcmPayload) {
  return getMessaging(getFirebaseApp()).send({
    token,
    ...messageFor(payload),
  });
}

export async function sendFcmBatch(tokens: string[], payload: FcmPayload) {
  return getMessaging(getFirebaseApp()).sendEachForMulticast({
    tokens,
    ...messageFor(payload),
  });
}

export function isInvalidFcmToken(error: unknown) {
  if (typeof error !== "object" || error === null || !("code" in error)) return false;
  return error.code === "messaging/registration-token-not-registered"
    || error.code === "messaging/invalid-registration-token";
}
