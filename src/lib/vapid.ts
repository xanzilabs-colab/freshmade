type VapidEnvironment = {
  NEXT_PUBLIC_VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
};

export function getVapidConfig(env?: VapidEnvironment) {
  const source = env ?? {
    NEXT_PUBLIC_VAPID_PUBLIC_KEY: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY,
    VAPID_PRIVATE_KEY: process.env.VAPID_PRIVATE_KEY,
    VAPID_SUBJECT: process.env.VAPID_SUBJECT,
  };
  const publicKey = source.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() || null;
  const privateKey = source.VAPID_PRIVATE_KEY?.trim() || null;
  const subject = source.VAPID_SUBJECT?.trim() || "mailto:support@getfetcha.co.za";
  return { publicKey, privateKey, subject, configured: Boolean(publicKey && privateKey) };
}

export function isSupportedPushEndpoint(value: string) {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    return url.protocol === "https:"
      && !url.username
      && !url.password
      && !url.port
      && (
        host === "fcm.googleapis.com"
        || host === "android.googleapis.com"
        || host === "updates.push.services.mozilla.com"
        || host === "web.push.apple.com"
        || host.endsWith(".notify.windows.com")
      );
  } catch {
    return false;
  }
}
