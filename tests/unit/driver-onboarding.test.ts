import { afterEach, describe, expect, it, vi } from "vitest";
import { getDriverOnboardingStatus } from "@/lib/driver-onboarding";

const mocks = vi.hoisted(() => ({
  profile: vi.fn(),
  bank: vi.fn(),
  documents: vi.fn(),
  acceptance: vi.fn(),
  application: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: () => ({
    from: (table: string) => {
      const builder = {
        select: () => builder,
        eq: () => builder,
        single: mocks.profile,
        maybeSingle: () => {
          if (table === "driver_private") return mocks.bank();
          if (table === "driver_onboarding_documents") return mocks.documents();
          if (table === "driver_applications") return mocks.application();
          return mocks.acceptance();
        },
      };
      return builder;
    },
  }),
}));

afterEach(() => vi.clearAllMocks());

describe("manual driver onboarding checklist", () => {
  it("keeps the compliance checklist incomplete until a driver licence is uploaded", async () => {
    mocks.profile.mockResolvedValue({ data: { manually_onboarded: true }, error: null });
    mocks.bank.mockResolvedValue({
      data: { bank_name: "Bank", account_type: "cheque", account_holder: "Driver", account_number_enc: "encrypted", branch_code: "123456" },
      error: null,
    });
    mocks.documents.mockResolvedValue({ data: { id_doc_path: "id.pdf", driver_license_path: null }, error: null });
    mocks.acceptance.mockResolvedValue({ data: { accepted_at: "2026-12-29T00:00:00Z", selfie_path: "selfie.jpg" }, error: null });

    const status = await getDriverOnboardingStatus("driver-id");

    expect(status).toMatchObject({
      manuallyOnboarded: true,
      complete: false,
      checklist: { bank: true, idDocument: true, driverLicense: false, agreements: true, selfie: true },
    });
  });

  it("unlocks the driver portal when bank, both identity documents and agreement evidence exist", async () => {
    mocks.profile.mockResolvedValue({ data: { manually_onboarded: true }, error: null });
    mocks.bank.mockResolvedValue({
      data: { bank_name: "Bank", account_type: "cheque", account_holder: "Driver", account_number_enc: "encrypted", branch_code: "123456" },
      error: null,
    });
    mocks.documents.mockResolvedValue({ data: { id_doc_path: "id.pdf", driver_license_path: "licence.pdf" }, error: null });
    mocks.acceptance.mockResolvedValue({ data: { accepted_at: "2026-12-29T00:00:00Z", selfie_path: "selfie.jpg" }, error: null });

    const status = await getDriverOnboardingStatus("driver-id");

    expect(status?.complete).toBe(true);
  });

  it("requires approved self-registered drivers to complete bank and agreement steps while reusing application documents", async () => {
    mocks.profile.mockResolvedValue({ data: { manually_onboarded: false, is_demo: false }, error: null });
    mocks.application.mockResolvedValue({
      data: { status: "approved", id_document_path: "application-id.pdf", driver_license_path: "application-licence.pdf" },
      error: null,
    });
    mocks.bank.mockResolvedValue({ data: null, error: null });
    mocks.documents.mockResolvedValue({ data: null, error: null });
    mocks.acceptance.mockResolvedValue({ data: null, error: null });

    const status = await getDriverOnboardingStatus("driver-id");

    expect(status).toMatchObject({
      manuallyOnboarded: false,
      complete: false,
      checklist: { bank: false, idDocument: true, driverLicense: true, agreements: false, selfie: false },
    });
  });

  it("does not start onboarding for a driver application that is not approved", async () => {
    mocks.profile.mockResolvedValue({ data: { manually_onboarded: false, is_demo: false }, error: null });
    mocks.application.mockResolvedValue({ data: { status: "pending" }, error: null });

    await expect(getDriverOnboardingStatus("driver-id")).resolves.toBeNull();
    expect(mocks.bank).not.toHaveBeenCalled();
  });
});
