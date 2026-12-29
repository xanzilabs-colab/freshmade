import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HttpError } from "@/lib/errors";
import { sendDriverSignupCode, sendLoginCode, sendVendorPhoneLinkCode, verifyVendorCode } from "@/lib/otp";

const mocks = vi.hoisted(() => ({
  supabaseAdmin: vi.fn(),
  supabaseServer: vi.fn(),
  from: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  not: vi.fn(),
  gte: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
  is: vi.fn(),
  gt: vi.fn(),
  order: vi.fn(),
  limit: vi.fn(),
  maybeSingle: vi.fn(),
  getUserById: vi.fn(),
  generateLink: vi.fn(),
  verifyOtp: vi.fn(),
  sendWa: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: mocks.supabaseAdmin }));
vi.mock("@/lib/supabase/server", () => ({ supabaseServer: mocks.supabaseServer }));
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
    update: mocks.update,
    delete: mocks.delete,
    is: mocks.is,
    gt: mocks.gt,
    order: mocks.order,
    limit: mocks.limit,
    maybeSingle: mocks.maybeSingle,
  };
  mocks.select.mockReturnValue(query);
  mocks.eq.mockReturnValue(query);
  mocks.not.mockReturnValue(query);
  mocks.gte.mockReturnValue(query);
  mocks.update.mockReturnValue(query);
  mocks.delete.mockReturnValue(query);
  mocks.is.mockReturnValue(query);
  mocks.gt.mockReturnValue(query);
  mocks.order.mockReturnValue(query);
  mocks.limit.mockReturnValue(query);
  mocks.insert.mockResolvedValue({ error: null });
  mocks.maybeSingle.mockResolvedValue({ data: null, error: null });
  mocks.from.mockReturnValue(query);
  mocks.supabaseAdmin.mockReturnValue({
    from: mocks.from,
    auth: { admin: { getUserById: mocks.getUserById, generateLink: mocks.generateLink } },
  });
  mocks.getUserById.mockResolvedValue({ data: { user: { email: "vendor@example.com" } }, error: null });
  mocks.generateLink.mockResolvedValue({ data: { properties: { hashed_token: "browser-session-token" } }, error: null });
  mocks.verifyOtp.mockResolvedValue({
    data: {
      user: { id: "vendor-user" },
      session: { access_token: "vendor-access-token", refresh_token: "vendor-refresh-token" },
    },
    error: null,
  });
  mocks.supabaseServer.mockResolvedValue({ auth: { verifyOtp: mocks.verifyOtp } });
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

  it("returns the verified vendor session for browser persistence", async () => {
    const phone = "+27815918802";
    const code = "123456";
    const codeHash = createHash("sha256")
      .update(`${phone}:${code}:${process.env.CRON_SECRET}`)
      .digest("hex");
    mocks.maybeSingle
      .mockResolvedValueOnce({ data: { id: "code-1", code_hash: codeHash, attempts: 0 }, error: null })
      .mockResolvedValueOnce({ data: { owner_id: "vendor-user" }, error: null })
      .mockResolvedValueOnce({ data: { id: "code-1" }, error: null });

    await expect(verifyVendorCode(phone, code)).resolves.toMatchObject({
      phone,
      session: {
        access_token: "vendor-access-token",
        refresh_token: "vendor-refresh-token",
      },
    });

    expect(mocks.generateLink).toHaveBeenCalledWith({ type: "magiclink", email: "vendor@example.com" });
    expect(mocks.verifyOtp).toHaveBeenCalledWith({
      token_hash: "browser-session-token",
      type: "magiclink",
    });
    expect(mocks.update).toHaveBeenCalledWith({ consumed_at: expect.any(String) });
    expect(mocks.supabaseServer).toHaveBeenCalled();
  });

  it("rejects a vendor magic link that does not establish the expected session", async () => {
    const phone = "+27815918802";
    const code = "123456";
    const codeHash = createHash("sha256")
      .update(`${phone}:${code}:${process.env.CRON_SECRET}`)
      .digest("hex");
    mocks.maybeSingle
      .mockResolvedValueOnce({ data: { id: "code-1", code_hash: codeHash, attempts: 0 }, error: null })
      .mockResolvedValueOnce({ data: { owner_id: "vendor-user" }, error: null });
    mocks.verifyOtp.mockResolvedValueOnce({
      data: { user: { id: "unexpected-user" }, session: null },
      error: null,
    });

    await expect(verifyVendorCode(phone, code)).rejects.toMatchObject({
      status: 500,
      message: "Could not establish a sign-in session.",
    });
    expect(mocks.update).not.toHaveBeenCalled();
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

  it("does not send a signup code from the vendor sign-in flow for an unrecognized number", async () => {
    mocks.maybeSingle.mockResolvedValue({ data: null, error: null });

    const result = await sendLoginCode("+27815918802", "vendor");

    expect(result).toEqual({ phone: "+27815918802", needsSignup: true });
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(mocks.sendWa).not.toHaveBeenCalled();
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
