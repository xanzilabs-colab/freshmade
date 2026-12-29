import { afterEach, describe, expect, it, vi } from "vitest";
import { sendManualDriverOnboarding } from "@/lib/manual-driver-onboarding";

const mocks = vi.hoisted(() => ({ sendWa: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/wa/send", () => ({ sendWa: mocks.sendWa }));

const previousAppUrl = process.env.NEXT_PUBLIC_APP_URL;
const previousTemplate = process.env.WHATSAPP_MANUAL_DRIVER_ONBOARDING_TEMPLATE;

afterEach(() => {
  vi.clearAllMocks();
  if (previousAppUrl === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
  else process.env.NEXT_PUBLIC_APP_URL = previousAppUrl;
  if (previousTemplate === undefined) delete process.env.WHATSAPP_MANUAL_DRIVER_ONBOARDING_TEMPLATE;
  else process.env.WHATSAPP_MANUAL_DRIVER_ONBOARDING_TEMPLATE = previousTemplate;
});

describe("manual driver WhatsApp onboarding", () => {
  it("starts a template-first conversation with the personalized driver profile link", async () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://getfetcha.co.za";

    await sendManualDriverOnboarding("+27821234567", "Amahle Mokoena");

    expect(mocks.sendWa).toHaveBeenCalledWith(
      "+27821234567",
      {
        type: "text",
        body: "Hi Amahle Mokoena, Fetcha has invited you to complete your driver profile. Use the page at https://getfetcha.co.za/driver/account to continue. Contact Fetcha support if you need help.",
      },
      { name: "manual_driver_onboarding_v2", vars: ["Amahle Mokoena", "https://getfetcha.co.za/driver/account"] },
      undefined,
      { templateFirst: true },
    );
  });

  it("ignores the rejected legacy template name and always uses v2", async () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://getfetcha.co.za";
    process.env.WHATSAPP_MANUAL_DRIVER_ONBOARDING_TEMPLATE = "manual_driver_onboarding";

    await sendManualDriverOnboarding("+27821234567", "Amahle Mokoena");

    expect(mocks.sendWa).toHaveBeenCalledWith(
      "+27821234567",
      expect.objectContaining({ type: "text", body: expect.not.stringMatching(/login|code|password|welcome/i) }),
      { name: "manual_driver_onboarding_v2", vars: ["Amahle Mokoena", "https://getfetcha.co.za/driver/account"] },
      undefined,
      { templateFirst: true },
    );
  });

  it("fails explicitly when the public app URL is not configured", async () => {
    delete process.env.NEXT_PUBLIC_APP_URL;

    await expect(sendManualDriverOnboarding("+27821234567", "Amahle Mokoena"))
      .rejects.toThrow("NEXT_PUBLIC_APP_URL is required");
    expect(mocks.sendWa).not.toHaveBeenCalled();
  });
});
