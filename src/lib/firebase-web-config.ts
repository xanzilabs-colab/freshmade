export type FirebaseWebConfig = {
  apiKey: string;
  appId: string;
  authDomain?: string;
  messagingSenderId: string;
  projectId: string;
  storageBucket?: string;
};

export function getFirebaseWebConfig(raw = process.env.NEXT_PUBLIC_FIREBASE_CONFIG): FirebaseWebConfig | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
    const config = value as Record<string, unknown>;
    if (typeof config.apiKey !== "string"
      || typeof config.appId !== "string"
      || typeof config.messagingSenderId !== "string"
      || typeof config.projectId !== "string") return null;
    return {
      apiKey: config.apiKey,
      appId: config.appId,
      authDomain: typeof config.authDomain === "string" ? config.authDomain : undefined,
      messagingSenderId: config.messagingSenderId,
      projectId: config.projectId,
      storageBucket: typeof config.storageBucket === "string" ? config.storageBucket : undefined,
    };
  } catch {
    return null;
  }
}

export function isFirebaseWebPushConfigured() {
  return Boolean(getFirebaseWebConfig() && process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY);
}
