import { beforeEach, describe, expect, it, vi } from "vitest";
import { HttpError } from "@/lib/errors";
import { getWhatsAppNotificationPreference, setWhatsAppNotificationPreference } from "@/lib/whatsapp-notification-preferences";

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  maybeSingle: vi.fn(),
  upsert: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: () => ({ from: mocks.from }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  const query = { select: mocks.select, eq: mocks.eq, maybeSingle: mocks.maybeSingle, upsert: mocks.upsert };
  mocks.from.mockReturnValue(query);
  mocks.select.mockReturnValue(query);
  mocks.eq.mockReturnValue(query);
  mocks.maybeSingle.mockResolvedValue({ data: { opted_in: true }, error: null });
  mocks.upsert.mockResolvedValue({ error: null });
});

describe("WhatsApp notification preferences", () => {
  it("defaults notifications off until a verified number has opted in", async () => {
    await expect(getWhatsAppNotificationPreference({ phone: null, phoneVerified: false }))
      .resolves.toMatchObject({ phoneVerified: false, whatsappUpdates: false });
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it("saves explicit verified-number opt-in for the vendor contact", async () => {
    await setWhatsAppNotificationPreference({
      userId: "user-1",
      vendorId: "vendor-1",
      phone: "+27820000000",
      phoneVerified: true,
      optedIn: true,
    });
    expect(mocks.from).toHaveBeenCalledWith("wa_contacts");
    expect(mocks.upsert).toHaveBeenCalledWith({
      phone_e164: "+27820000000",
      user_id: "user-1",
      vendor_id: "vendor-1",
      opted_in: true,
    }, { onConflict: "phone_e164" });
  });

  it("rejects enabling WhatsApp updates without a verified phone", async () => {
    await expect(setWhatsAppNotificationPreference({
      userId: "user-1",
      phone: "+27820000000",
      phoneVerified: false,
      optedIn: true,
    })).rejects.toBeInstanceOf(HttpError);
    expect(mocks.from).not.toHaveBeenCalled();
  });
});
