import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HttpError } from "@/lib/errors";
import { sendDriverSignupCode, sendLoginCode, sendVendorPhoneLinkCode } from "@/lib/otp";

const mocks = vi.hoisted(() => ({
  supabaseAdmin: vi.fn(),
  from: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  not: vi.fn(),
  gte: vi.fn(),
  insert: vi.fn(),
  delete: vi.fn(),
  maybeSingle: vi.fn(),
  sendWa: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: mocks.supabaseAdmin }));
vi.mock("@/lib/wa/send", () => ({ sendWa: mocks.sendWa }));

const previousCronSecret = process.env.CRON_SECRET;

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_WHATSAPP_AUTH_ENABLED", "true");
  process.env.CRON_SECRET = "test-cron-secret-that-is-long-enough";
  const query = {
    select: mocks.select,
    eq: mocks.eq,
    not: mocks.not,
    gte: mocks.gte,
    insert: mocks.insert,
    delete: mocks.delete,
    maybeSingle: mocks.maybeSingle,
  };
  mocks.select.mockReturnValue(query);
  mocks.eq.mockReturnValue(query);
  mocks.not.mockReturnValue(query);
  mocks.gte.mockReturnValue(query);
  mocks.delete.mockReturnValue(query);
  mocks.insert.mockResolvedValue({ error: null });
  mocks.maybeSingle.mockResolvedValue({ data: null, error: null });
  mocks.from.mockReturnValue(query);
  mocks.supabaseAdmin.mockReturnValue({ from: mocks.from });
  mocks.sendWa.mockResolvedValue({ id: "message-1" });
});

afterEach(() => {
  vi.unstubAllEnvs();
  if (previousCronSecret === undefined) delete process.env.CRON_SECRET;
  else process.env.CRON_SECRET = previousCronSecret;
});

describe("WhatsApp authentication feature flag", () => {
  it("blocks OTP creation without contacting Supabase or Zernio while disabled", async () => {
    vi.stubEnv("NEXT_PUBLIC_WHATSAPP_AUTH_ENABLED", "false");

    await expect(sendLoginCode("+27815918802", "vendor")).rejects.toMatchObject({
      status: 503,
      message: expect.stringContaining("WhatsApp verification is temporarily unavailable"),
    });

    expect(mocks.from).not.toHaveBeenCalled();
    expect(mocks.sendWa).not.toHaveBeenCalled();
  });
});

describe("vendor WhatsApp code requests", () => {
  it("uses the approved OTP template when linking WhatsApp to an email-created shop", async () => {
    mocks.maybeSingle
      .mockResolvedValueOnce({ data: { id: "vendor-1", whatsapp_e164: null }, error: null })
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: null, error: null });

    await expect(sendVendorPhoneLinkCode("+27815918802", "user-1")).resolves.toEqual({
      phone: "+27815918802",
      alreadyLinked: false,
    });

    expect(mocks.insert).toHaveBeenCalledWith(expect.objectContaining({
      phone_e164: "+27815918802",
      purpose: "vendor",
    }));
    expect(mocks.sendWa).toHaveBeenCalledWith(
      "+27815918802",
      expect.objectContaining({ type: "text", body: expect.stringContaining("sign-in code") }),
      { name: "login_code", vars: [expect.stringMatching(/^\d{6}$/), expect.stringMatching(/^\d{6}$/)] },
      undefined,
      { templateFirst: true },
    );
  });

  it("does not resend a code for a WhatsApp number already verified on the shop", async () => {
    mocks.maybeSingle
      .mockResolvedValueOnce({ data: { id: "vendor-1", whatsapp_e164: "+27815918802" }, error: null })
      .mockResolvedValueOnce({ data: { id: "vendor-1" }, error: null })
      .mockResolvedValueOnce({ data: { id: "user-1", phone_verified: true }, error: null });

    await expect(sendVendorPhoneLinkCode("+27815918802", "user-1")).resolves.toEqual({
      phone: "+27815918802",
      alreadyLinked: true,
    });

    expect(mocks.insert).not.toHaveBeenCalled();
    expect(mocks.sendWa).not.toHaveBeenCalled();
  });

  it("sends a sign-in code to an existing vendor", async () => {
    mocks.maybeSingle.mockResolvedValue({ data: { id: "vendor-1" }, error: null });

    const result = await sendLoginCode("+27815918802", "vendor");

    expect(result).toEqual({ phone: "+27815918802", needsSignup: false });
    expect(mocks.insert).toHaveBeenCalledWith(expect.objectContaining({ purpose: "vendor" }));
    expect(mocks.sendWa).toHaveBeenCalledWith(
      "+27815918802",
      expect.objectContaining({ type: "text", body: expect.stringContaining("sign-in code") }),
      { name: "login_code", vars: [expect.stringMatching(/^\d{6}$/), expect.stringMatching(/^\d{6}$/)] },
      undefined,
      { templateFirst: true },
    );
    const template = mocks.sendWa.mock.calls[0]?.[2];
    expect(template.vars[0]).toBe(template.vars[1]);
  });

  it("uses a verified vendor profile phone when the shop WhatsApp field is not linked", async () => {
    mocks.maybeSingle
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: { id: "vendor-user" }, error: null });

    await expect(sendLoginCode("+27815918802", "vendor")).resolves.toEqual({
      phone: "+27815918802",
      needsSignup: false,
    });

    expect(mocks.eq).toHaveBeenCalledWith("role", "vendor");
    expect(mocks.insert).toHaveBeenCalledWith(expect.objectContaining({ purpose: "vendor" }));
    expect(mocks.sendWa).toHaveBeenCalled();
  });

  it("removes a code when WhatsApp delivery fails so retries are not blocked", async () => {
    mocks.maybeSingle.mockResolvedValue({ data: { id: "vendor-1" }, error: null });
    mocks.sendWa.mockRejectedValue(new Error("Zernio unavailable."));

    await expect(sendLoginCode("+27815918802", "vendor")).rejects.toMatchObject({
      status: 503,
      message: expect.stringContaining("Zernio unavailable."),
    });

    expect(mocks.delete).toHaveBeenCalled();
  });

  it("returns a window-closed error without retaining an undelivered login code", async () => {
    mocks.maybeSingle.mockResolvedValue({ data: { id: "vendor-1" }, error: null });
    mocks.sendWa.mockRejectedValue(new HttpError(409, "The WhatsApp 24-hour messaging window is closed.", "whatsapp_window_closed"));

    await expect(sendLoginCode("+27815918802", "vendor")).rejects.toMatchObject({
      status: 409,
      code: "whatsapp_window_closed",
    });

    expect(mocks.sendWa).toHaveBeenCalledWith(
      "+27815918802",
      expect.objectContaining({ type: "text", body: expect.stringContaining("sign-in code") }),
      { name: "login_code", vars: [expect.stringMatching(/^\d{6}$/), expect.stringMatching(/^\d{6}$/)] },
      undefined,
      { templateFirst: true },
    );
    expect(mocks.delete).toHaveBeenCalled();
  });

  it("sends a signup code and marks an unrecognized vendor number for onboarding", async () => {
    mocks.maybeSingle.mockResolvedValue({ data: null, error: null });

    const result = await sendLoginCode("+27815918802", "vendor");

    expect(result).toEqual({ phone: "+27815918802", needsSignup: true });
    expect(mocks.insert).toHaveBeenCalledWith(expect.objectContaining({ purpose: "vendor_signup" }));
    expect(mocks.sendWa).toHaveBeenCalledWith(
      "+27815918802",
      expect.objectContaining({ type: "text" }),
      { name: "login_code", vars: [expect.stringMatching(/^\d{6}$/), expect.stringMatching(/^\d{6}$/)] },
      undefined,
      { templateFirst: true },
    );
  });
});

describe("customer WhatsApp code requests", () => {
  it("routes an unrecognized number to WhatsApp account setup instead of showing an unsent code field", async () => {
    mocks.maybeSingle.mockResolvedValue({ data: null, error: null });

    const result = await sendLoginCode("+27815918802", "customer");

    expect(result).toEqual({
      phone: "+27815918802",
      needsSignup: false,
      requiresWhatsAppLogin: true,
    });
    expect(mocks.sendWa).not.toHaveBeenCalled();
  });
});

describe("driver WhatsApp sign-in codes", () => {
  it("uses the approved login template for an existing driver account", async () => {
    mocks.maybeSingle.mockResolvedValue({ data: { id: "driver-1" }, error: null });

    const result = await sendLoginCode("+27815918802", "driver");

    expect(result).toEqual({
      phone: "+27815918802",
      needsSignup: false,
      requiresWhatsAppLogin: false,
    });
    expect(mocks.insert).toHaveBeenCalledWith(expect.objectContaining({
      phone_e164: "+27815918802",
      purpose: "driver",
    }));
    expect(mocks.sendWa).toHaveBeenCalledWith(
      "+27815918802",
      expect.objectContaining({ type: "text", body: expect.stringContaining("sign-in code") }),
      { name: "login_code", vars: [expect.stringMatching(/^\d{6}$/), expect.stringMatching(/^\d{6}$/)] },
      undefined,
      { templateFirst: true },
    );
    expect(mocks.eq).toHaveBeenCalledWith("role", "driver");
  });

  it("does not issue a code to numbers that are not linked to driver accounts", async () => {
    mocks.maybeSingle.mockResolvedValue({ data: null, error: null });

    await expect(sendLoginCode("+27815918802", "driver")).resolves.toEqual({
      phone: "+27815918802",
      needsSignup: false,
      requiresWhatsAppLogin: true,
    });
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(mocks.sendWa).not.toHaveBeenCalled();
  });
});

describe("driver application WhatsApp codes", () => {
  it("uses a separate signup purpose for verified driver applications", async () => {
    await sendDriverSignupCode("+27815918802");

    expect(mocks.insert).toHaveBeenCalledWith(expect.objectContaining({ purpose: "driver_signup" }));
    expect(mocks.sendWa).toHaveBeenCalledWith(
      "+27815918802",
      expect.objectContaining({ type: "text", body: expect.stringContaining("sign-in code") }),
      { name: "login_code", vars: [expect.stringMatching(/^\d{6}$/), expect.stringMatching(/^\d{6}$/)] },
      undefined,
      { templateFirst: true },
    );
  });
});
