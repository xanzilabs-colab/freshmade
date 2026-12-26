import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "../../src/app/.well-known/assetlinks.json/route";

afterEach(() => vi.unstubAllEnvs());

describe("Android App Links asset statements", () => {
  it("does not serve unverified statements when fingerprints are missing", async () => {
    vi.stubEnv("ANDROID_APP_LINKS_SHA256_CERT_FINGERPRINTS", "");
    const response = GET();
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      error: "Android App Links signing fingerprints are not configured.",
    });
  });

  it("returns all configured app IDs only when every fingerprint is valid", async () => {
    const fingerprint = Array.from({ length: 32 }, () => "AB").join(":");
    vi.stubEnv("ANDROID_APP_LINKS_SHA256_CERT_FINGERPRINTS", JSON.stringify({
      "co.za.freshamade.app": [fingerprint],
      "co.za.freshamade.app.driver": [fingerprint],
      "co.za.freshamade.app.vendor": [fingerprint],
    }));

    const response = GET();
    expect(response.status).toBe(200);
    const statements = await response.json() as { target: { package_name: string; sha256_cert_fingerprints: string[] } }[];
    expect(statements.map((statement) => statement.target.package_name)).toEqual([
      "co.za.freshamade.app",
      "co.za.freshamade.app.driver",
      "co.za.freshamade.app.vendor",
    ]);
    expect(statements.every((statement) => statement.target.sha256_cert_fingerprints[0] === fingerprint)).toBe(true);
  });
});
