import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { notifyDriverApplicationDecision } from "@/lib/driver-application-notifications";

const mocks = vi.hoisted(() => ({
  sendWa: vi.fn(),
  sendLoginCode: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/wa/send", () => ({ sendWa: mocks.sendWa }));
vi.mock("@/lib/otp", () => ({ sendLoginCode: mocks.sendLoginCode }));

const previousAppUrl = process.env.NEXT_PUBLIC_APP_URL;

beforeEach(() => {
  vi.clearAllMocks();
  process.env.NEXT_PUBLIC_APP_URL = "https://getfetcha.co.za";
  mocks.sendWa.mockResolvedValue({ id: "message-1" });
  mocks.sendLoginCode.mockResolvedValue(undefined);
});

afterEach(() => {
  if (previousAppUrl === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
  else process.env.NEXT_PUBLIC_APP_URL = previousAppUrl;
});

describe("driver application decision notifications", () => {
  it("sends an approval Utility message and a separate approved login code", async () => {
    const warnings = await notifyDriverApplicationDecision("+27821234567", "Amahle Mokoena", "approve");

    expect(warnings).toEqual([]);
    expect(mocks.sendWa).toHaveBeenCalledWith(
      "+27821234567",
      {
        type: "text",
        body: "Hi Amahle Mokoena, Fetcha has approved your driver application. Continue your driver profile at https://getfetcha.co.za/driver/account to complete setup.",
      },
      {
        name: "driver_application_approved_v1",
        vars: ["Amahle Mokoena", "https://getfetcha.co.za/driver/account"],
      },
      undefined,
      { templateFirst: true },
    );
    expect(mocks.sendLoginCode).toHaveBeenCalledWith("+27821234567", "driver");
  });

  it("sends a rejection Utility message without issuing a sign-in code", async () => {
    const warnings = await notifyDriverApplicationDecision("+27821234567", "Amahle Mokoena", "reject");

    expect(warnings).toEqual([]);
    expect(mocks.sendWa).toHaveBeenCalledWith(
      "+27821234567",
      {
        type: "text",
        body: "Hi Amahle Mokoena, Fetcha has reviewed your driver application and cannot approve it right now. Contact Fetcha support if you have questions.",
      },
      { name: "driver_application_rejected_v1", vars: ["Amahle Mokoena"] },
      undefined,
      { templateFirst: true },
    );
    expect(mocks.sendLoginCode).not.toHaveBeenCalled();
  });
});
