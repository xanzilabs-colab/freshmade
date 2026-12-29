import { beforeEach, describe, expect, it, vi } from "vitest";
import { handleDriverMessage } from "@/lib/wa/bot/driver";

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  single: vi.fn(),
  maybeSingle: vi.fn(),
  optedIn: vi.fn(),
  currentTable: "",
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: () => ({ from: mocks.from }) }));
vi.mock("@/lib/driver-onboarding", () => ({
  getDriverOnboardingStatus: vi.fn().mockResolvedValue(null),
  requireDriverOnboardingComplete: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/whatsapp-notification-preferences", () => ({
  setWhatsAppNotificationPreference: mocks.optedIn,
}));
vi.mock("@/lib/wa/zernio", () => ({ zernioProvider: { downloadMedia: vi.fn() } }));
vi.mock("@/lib/orders", () => ({ transitionOrder: vi.fn(), vendorAccept: vi.fn() }));
vi.mock("@/lib/notify", () => ({ notifyOrderEvent: vi.fn(), notifyParcelEvent: vi.fn() }));

beforeEach(() => {
  vi.clearAllMocks();
  const query = { select: mocks.select, eq: mocks.eq, single: mocks.single, maybeSingle: mocks.maybeSingle };
  mocks.from.mockImplementation((table: string) => {
    mocks.currentTable = table;
    return query;
  });
  mocks.select.mockReturnValue(query);
  mocks.eq.mockReturnValue(query);
  mocks.single.mockImplementation(async () => ({
    data: mocks.currentTable === "driver_profiles"
      ? {
        is_demo: false,
        is_on_duty: true,
        is_livestock_courier: false,
        vehicle_type: "car",
        is_cod_enabled: true,
        unremitted_cash_debt: 0,
      }
      : { phone_e164: "+27820000000", phone_verified: true },
    error: null,
  }));
  mocks.maybeSingle.mockResolvedValue({ data: { opted_in: false }, error: null });
  mocks.optedIn.mockResolvedValue(undefined);
});

describe("WhatsApp driver actions", () => {
  it("uses explicit opt-in to enable real-time WhatsApp delivery alerts", async () => {
    let response: unknown;
    await handleDriverMessage(
      {
        messageId: "driver-alerts",
        from: "+27820000000",
        timestamp: Math.floor(Date.now() / 1000),
        kind: "button",
        replyId: "d:alerts:on",
      },
      "driver-user",
      { phone_e164: "+27820000000", state: "idle", ctx: {}, vendor_id: null },
      async (message) => { response = message; },
      async () => undefined,
    );

    expect(mocks.optedIn).toHaveBeenCalledWith({
      userId: "driver-user",
      phone: "+27820000000",
      phoneVerified: true,
      optedIn: true,
    });
    expect(response).toMatchObject({
      type: "list",
      sections: expect.arrayContaining([
        expect.objectContaining({ rows: expect.arrayContaining([expect.objectContaining({ id: "d:available" })]) }),
      ]),
    });
  });
});
