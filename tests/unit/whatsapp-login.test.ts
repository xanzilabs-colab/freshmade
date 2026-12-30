import { describe, expect, it } from "vitest";
import {
  hmacSha256Hex,
  isWhatsAppBotCommand,
  matchWhatsAppLoginCode,
  normalizeSouthAfricanWhatsAppNumber,
  pendingLoginCodeState,
  verifyZernioWebhookSignature,
} from "@/lib/whatsapp-login";

describe("WhatsApp guest login", () => {
  const expiresAt = new Date(2_000).toISOString();
  const waiting = { codeHash: "hash-1", status: "waiting", expiresAt };

  it("accepts a live waiting code", () => {
    expect(pendingLoginCodeState(waiting, "hash-1", 1_000)).toBe("valid");
  });

  it("rejects expired, reused and unknown codes", () => {
    expect(pendingLoginCodeState(waiting, "hash-1", 2_000)).toBe("expired");
    expect(pendingLoginCodeState({ ...waiting, status: "completed" }, "hash-1", 1_000)).toBe("used");
    expect(pendingLoginCodeState(null, "hash-1", 1_000)).toBe("unknown");
  });

  it("validates the signed raw webhook payload", async () => {
    const payload = '{"event":"message.received"}';
    const signature = await hmacSha256Hex(payload, "a sufficiently long webhook secret");
    const invalidSignature = await hmacSha256Hex(`${payload}tampered`, "a sufficiently long webhook secret");

    await expect(verifyZernioWebhookSignature(payload, signature, "a sufficiently long webhook secret")).resolves.toBe(true);
    await expect(verifyZernioWebhookSignature(payload, invalidSignature, "a sufficiently long webhook secret")).resolves.toBe(false);
    await expect(verifyZernioWebhookSignature(payload, signature, null)).resolves.toBe(false);
    await expect(verifyZernioWebhookSignature(payload, "not-a-signature", "secret")).resolves.toBe(false);
  });

  it("parses login-code messages and normalizes South African phone numbers", () => {
    expect(matchWhatsAppLoginCode(" Login code: 01234567 ")).toBe("01234567");
    expect(matchWhatsAppLoginCode("01234567")).toBe("01234567");
    expect(matchWhatsAppLoginCode("Login code: 123456")).toBeNull();
    expect(normalizeSouthAfricanWhatsAppNumber("082 000 0000")).toBe("+27820000000");
    expect(normalizeSouthAfricanWhatsAppNumber("+27 82 000 0000")).toBe("+27820000000");
    expect(normalizeSouthAfricanWhatsAppNumber("27820000000")).toBe("+27820000000");
    expect(normalizeSouthAfricanWhatsAppNumber("123")).toBeNull();
  });

  it("routes bot commands instead of treating them as login names", () => {
    expect(isWhatsAppBotCommand("hello")).toBe(true);
    expect(isWhatsAppBotCommand("Menu!")).toBe(true);
    expect(isWhatsAppBotCommand("LOGIN")).toBe(true);
    expect(isWhatsAppBotCommand("ACCEPT FM-123456")).toBe(true);
    expect(isWhatsAppBotCommand("Jane Doe")).toBe(false);
  });
});
