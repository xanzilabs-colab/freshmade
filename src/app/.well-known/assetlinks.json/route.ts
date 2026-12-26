import { z } from "zod";
import appConfig from "../../../../config/fetcha-apps.json";

const fingerprint = z.string().regex(/^[A-Fa-f0-9]{2}(?::[A-Fa-f0-9]{2}){31}$/);
const fingerprintMap = z.record(z.string(), z.array(fingerprint).min(1));

export function GET() {
  const raw = process.env.ANDROID_APP_LINKS_SHA256_CERT_FINGERPRINTS;
  if (!raw) {
    return Response.json(
      { error: "Android App Links signing fingerprints are not configured." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch (error) {
    console.error("ANDROID_APP_LINKS_SHA256_CERT_FINGERPRINTS must be valid JSON.", error);
    return Response.json(
      { error: "Android App Links signing fingerprints are invalid." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  const parsed = fingerprintMap.safeParse(value);
  const applications = parsed.success
    ? appConfig.androidApps.map((app) => ({
        relation: ["delegate_permission/common.handle_all_urls"],
        target: {
          namespace: "android_app",
          package_name: app.applicationId,
          sha256_cert_fingerprints: parsed.data[app.applicationId],
        },
      }))
    : [];
  if (!parsed.success || applications.some((entry) => !entry.target.sha256_cert_fingerprints)) {
    console.error("Android App Links fingerprints must include each app package and a valid SHA-256 certificate fingerprint.");
    return Response.json(
      { error: "Android App Links fingerprints are incomplete or invalid." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  return Response.json(applications, {
    headers: { "Cache-Control": "public, max-age=300" },
  });
}
