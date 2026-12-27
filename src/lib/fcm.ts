import { createPrivateKey } from "node:crypto";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getMessaging } from "firebase-admin/messaging";
import { z } from "zod";
import { getFirebaseWebConfig } from "@/lib/firebase-web-config";
import { ANDROID_PUSH_CHANNEL_ID } from "@/lib/push-config";

const ServiceAccount = z.object({
  project_id: z.string().min(1),
  client_email: z.string().email(),
  private_key: z.string().min(1),
});

type FcmPayload = { title: string; body: string; url: string };

function parseServiceAccount(value: unknown) {
  const parsed = ServiceAccount.safeParse(value);
  if (!parsed.success) return null;
  const privateKey = parsed.data.private_key.replace(/\\n/g, "\n").trim();
  try {
    createPrivateKey(privateKey);
  } catch {
    return null;
  }
  return { ...parsed.data, private_key: privateKey };
}

export function isFcmConfigured(webProjectId = getFirebaseWebConfig()?.projectId) {
  try {
    getServiceAccount(webProjectId);
    return true;
  } catch {
    return false;
  }
}

function getServiceAccount(webProjectId = getFirebaseWebConfig()?.projectId) {
  const individualCredentialsPresent = Boolean(
    process.env.FIREBASE_PROJECT_ID || process.env.FIREBASE_CLIENT_EMAIL || process.env.FIREBASE_PRIVATE_KEY,
  );
  const individualAccount = individualCredentialsPresent
    ? parseServiceAccount({
        project_id: process.env.FIREBASE_PROJECT_ID,
        client_email: process.env.FIREBASE_CLIENT_EMAIL,
        private_key: process.env.FIREBASE_PRIVATE_KEY,
      })
    : null;
  if (individualAccount && (!webProjectId || individualAccount.project_id === webProjectId)) return individualAccount;
  const individualFailureReason = individualCredentialsPresent
    ? !individualAccount ? "invalid_service_account_or_private_key" : "project_id_mismatch"
    : null;

  const raw = process.env.FCM_SERVICE_ACCOUNT_JSON?.trim();
  if (raw) {
    let jsonAccount = null;
    try {
      jsonAccount = parseServiceAccount(JSON.parse(raw));
    } catch {
      console.error("FCM_SERVICE_ACCOUNT_JSON is not valid JSON.");
    }
    if (jsonAccount && (!webProjectId || jsonAccount.project_id === webProjectId)) return jsonAccount;
    if (jsonAccount) {
      console.error("Firebase service-account project does not match the web push project.", {
        credentialSource: "FCM_SERVICE_ACCOUNT_JSON",
      });
    } else {
      console.error("FCM_SERVICE_ACCOUNT_JSON is missing valid service-account fields or a valid PEM private key.");
    }
  }

  if (individualFailureReason) {
    console.error("Individual Firebase Admin credentials are unusable.", { reason: individualFailureReason });
  }
  if (!webProjectId) {
    console.error("Firebase web push project configuration is missing or invalid.");
  }
  throw new Error("Firebase Admin credentials are invalid or do not match the Firebase web project.");
}

function getFirebaseApp() {
  const account = getServiceAccount();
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
      notification: {
        icon: "/icons/fetcha-192.png",
        requireInteraction: true,
        renotify: true,
      },
    },
    android: {
      priority: "high" as const,
      notification: {
        channelId: ANDROID_PUSH_CHANNEL_ID,
        priority: "max" as const,
        defaultSound: true,
        defaultVibrateTimings: true,
      },
    },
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

export function getFcmErrorMetadata(error: unknown) {
  const code = typeof error === "object" && error !== null && "code" in error && typeof error.code === "string"
    ? error.code
    : "unknown";
  return {
    code,
    message: error instanceof Error ? error.message : "Firebase delivery failed with a non-Error value.",
  };
}
