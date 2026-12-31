import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireGoogleAccount: vi.fn(),
  supabaseAdmin: vi.fn(),
  verifyDriverSignupCode: vi.fn(),
  from: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  maybeSingle: vi.fn(),
}));

vi.mock("@/lib/google-auth", () => ({ requireGoogleAccount: mocks.requireGoogleAccount }));
vi.mock("@/lib/otp", () => ({ verifyDriverSignupCode: mocks.verifyDriverSignupCode }));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: mocks.supabaseAdmin }));

import { GET, POST } from "@/app/api/driver/apply/route";

describe("driver application API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireGoogleAccount.mockResolvedValue({
      id: "driver-applicant",
      email: "applicant@example.com",
      user_metadata: { full_name: "Driver Applicant" },
    });
    mocks.maybeSingle.mockResolvedValue({ data: null, error: null });
    mocks.eq.mockReturnValue({ maybeSingle: mocks.maybeSingle });
    mocks.select.mockReturnValue({ eq: mocks.eq });
    mocks.from.mockReturnValue({ select: mocks.select });
    mocks.supabaseAdmin.mockReturnValue({ from: mocks.from });
  });

  it("returns the authenticated Google applicant details with application status", async () => {
    mocks.maybeSingle
      .mockResolvedValueOnce({ data: { role: "customer" }, error: null })
      .mockResolvedValueOnce({ data: { status: "pending" }, error: null });

    const response = await GET();

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      status: "pending",
      fullName: "Driver Applicant",
      email: "applicant@example.com",
    });
    expect(mocks.requireGoogleAccount).toHaveBeenCalledOnce();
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
