import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sendWa } from "@/lib/wa/send";

const mocks = vi.hoisted(() => ({
  supabaseAdmin: vi.fn(),
  from: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  maybeSingle: vi.fn(),
  send: vi.fn(),
  sendTemplate: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: mocks.supabaseAdmin }));
vi.mock("@/lib/wa/zernio", () => ({
  zernioProvider: { send: mocks.send, sendTemplate: mocks.sendTemplate },
}));

beforeEach(() => {
  vi.clearAllMocks();
  const query = { select: mocks.select, eq: mocks.eq, maybeSingle: mocks.maybeSingle };
  mocks.select.mockReturnValue(query);
  mocks.eq.mockReturnValue(query);
  mocks.from.mockReturnValue(query);
  mocks.supabaseAdmin.mockReturnValue({ from: mocks.from });
  mocks.maybeSingle.mockResolvedValue({ data: { last_inbound_at: new Date(Date.now() - 23 * 60 * 60 * 1000).toISOString(), conversation_id: "conversation-1" }, error: null });
  mocks.send.mockResolvedValue({ id: "message-1" });
  mocks.sendTemplate.mockResolvedValue({ id: "template-message-1" });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("WhatsApp conversation window", () => {
  it("sends a plain message while the full 24-hour window is still open", async () => {
    await sendWa("+27815918802", { type: "text", body: "Code 123456" });

    expect(mocks.send).toHaveBeenCalledWith("+27815918802", { type: "text", body: "Code 123456" }, undefined);
    expect(mocks.sendTemplate).not.toHaveBeenCalled();
  });

  it("refuses a plain message at or after 24 hours and requests no template", async () => {
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now);
    mocks.maybeSingle.mockResolvedValue({ data: { last_inbound_at: new Date(now - 24 * 60 * 60 * 1000).toISOString(), conversation_id: "conversation-1" }, error: null });

    await expect(sendWa("+27815918802", { type: "text", body: "Code 123456" })).rejects.toMatchObject({
      status: 409,
      code: "whatsapp_window_closed",
    });

    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.sendTemplate).not.toHaveBeenCalled();
  });

  it("starts an OTP conversation with its approved template when the 24-hour window is closed", async () => {
    mocks.maybeSingle.mockResolvedValue({
      data: { last_inbound_at: new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString(), conversation_id: "conversation-1" },
      error: null,
    });

    await expect(sendWa(
      "+27815918802",
      { type: "text", body: "Your Fetcha sign-in code is 123456." },
      { name: "login_code", vars: ["123456"] },
      "otp-1",
      { templateFirst: true },
    )).resolves.toEqual({ id: "template-message-1" });

    expect(mocks.sendTemplate).toHaveBeenCalledWith(
      "+27815918802",
      { name: "login_code", lang: "en", vars: ["123456"] },
      "otp-1",
    );
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("starts onboarding in a fresh conversation through its approved template", async () => {
    mocks.maybeSingle.mockResolvedValue({ data: null, error: null });

    await expect(sendWa(
      "+27815918802",
      { type: "text", body: "Hi Amahle Mokoena, Fetcha has invited you to complete your driver profile. Use the page at https://driver.getfetcha.co.za/driver/account to continue. Contact Fetcha support if you need help." },
      { name: "manual_driver_onboarding_v3", vars: ["Amahle Mokoena", "https://driver.getfetcha.co.za/driver/account"] },
      undefined,
      { templateFirst: true },
    )).resolves.toEqual({ id: "template-message-1" });

    expect(mocks.sendTemplate).toHaveBeenCalledWith(
      "+27815918802",
      {
        name: "manual_driver_onboarding_v3",
        lang: "en",
        vars: ["Amahle Mokoena", "https://driver.getfetcha.co.za/driver/account"],
      },
      undefined,
    );
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("reports an unavailable onboarding template instead of claiming the messaging window is closed", async () => {
    mocks.maybeSingle.mockResolvedValue({ data: null, error: null });
    mocks.sendTemplate.mockRejectedValue(new Error('Approved WhatsApp template "manual_driver_onboarding_v3" was not found.'));

    await expect(sendWa(
      "+27815918802",
      { type: "text", body: "Hi Amahle Mokoena, Fetcha has invited you to complete your driver profile. Use the page at https://driver.getfetcha.co.za/driver/account to continue. Contact Fetcha support if you need help." },
      { name: "manual_driver_onboarding_v3", vars: ["Amahle Mokoena", "https://driver.getfetcha.co.za/driver/account"] },
      undefined,
      { templateFirst: true },
    )).rejects.toMatchObject({ status: 503, code: "whatsapp_template_unavailable" });
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("falls back to an in-window text message immediately when the OTP template fails", async () => {
    const message = { type: "text" as const, body: "Your Fetcha sign-in code is 123456." };
    mocks.sendTemplate.mockRejectedValue(new Error("Zernio could not send the template."));

    await expect(sendWa(
      "+27815918802",
      message,
      { name: "login_code", vars: ["123456"] },
      "otp-2",
      { templateFirst: true },
    )).resolves.toEqual({ id: "message-1" });

    expect(mocks.send).toHaveBeenCalledWith("+27815918802", message, "otp-2:window-fallback");
  });

  it("surfaces the template failure instead of misreporting a closed WhatsApp window", async () => {
    mocks.maybeSingle.mockResolvedValue({
      data: { last_inbound_at: new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString(), conversation_id: "conversation-1" },
      error: null,
    });
    mocks.sendTemplate.mockRejectedValue(new Error("Zernio could not send the template."));

    await expect(sendWa(
      "+27815918802",
      { type: "text", body: "Your Fetcha sign-in code is 123456." },
      { name: "login_code", vars: ["123456"] },
      undefined,
      { templateFirst: true },
    )).rejects.toThrow("Zernio could not send the template.");

    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("uses the existing WhatsApp window fallback if the window closes before the text fallback", async () => {
    mocks.sendTemplate.mockRejectedValue(new Error("Zernio could not send the template."));
    mocks.send.mockRejectedValue(new Error("Zernio returned 400: 131047 Outside the 24-hour messaging window."));

    await expect(sendWa(
      "+27815918802",
      { type: "text", body: "Your Fetcha sign-in code is 123456." },
      { name: "login_code", vars: ["123456"] },
      undefined,
      { templateFirst: true },
    )).rejects.toMatchObject({ status: 409, code: "whatsapp_window_closed" });
  });
});
