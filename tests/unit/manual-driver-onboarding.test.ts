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
  it("starts a template-first conversation with the personalized name and login link", async () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://getfetcha.co.za";
    process.env.WHATSAPP_MANUAL_DRIVER_ONBOARDING_TEMPLATE = "driver_welcome";

    await sendManualDriverOnboarding("+27821234567", "Amahle Mokoena");

    expect(mocks.sendWa).toHaveBeenCalledWith(
      "+27821234567",
      {
        type: "text",
        body: expect.stringContaining("Hello Amahle Mokoena, welcome to Fetcha!"),
      },
      { name: "driver_welcome", vars: ["Amahle Mokoena", "https://getfetcha.co.za/driver/login"] },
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
