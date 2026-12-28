import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireGoogleAccount: vi.fn(),
  supabaseAdmin: vi.fn(),
  verifyDriverSignupCode: vi.fn(),
}));

vi.mock("@/lib/google-auth", () => ({ requireGoogleAccount: mocks.requireGoogleAccount }));
vi.mock("@/lib/otp", () => ({ verifyDriverSignupCode: mocks.verifyDriverSignupCode }));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: mocks.supabaseAdmin }));

import { POST } from "@/app/api/driver/apply/route";

describe("driver application API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireGoogleAccount.mockResolvedValue({ id: "driver-applicant", email: "applicant@example.com" });
  });

  it("rejects a van vehicle type before accessing driver application data", async () => {
    const request = new Request("https://driver.getfetcha.co.za/api/driver/apply", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fullName: "Driver Applicant",
        phone: "0821234567",
        code: "123456",
        vehicleType: "van",
        consentAccepted: true,
      }),
    });

    const response = await POST(request);

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "invalid_input" });
    expect(mocks.supabaseAdmin).not.toHaveBeenCalled();
  });
});
