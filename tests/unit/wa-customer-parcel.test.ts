import { beforeEach, describe, expect, it, vi } from "vitest";
import { createWhatsAppParcel } from "@/lib/wa/bot/customer-parcel";

const mocks = vi.hoisted(() => ({
  supabaseAdmin: vi.fn(),
  from: vi.fn(),
  rpc: vi.fn(),
  notifyParcelEvent: vi.fn(),
  single: vi.fn(),
  insert: vi.fn(),
  select: vi.fn(),
  update: vi.fn(),
  eq: vi.fn(),
  createSignedUrl: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: mocks.supabaseAdmin }));
vi.mock("@/lib/crypto", () => ({
  encryptParcelPickupPin: () => "encrypted-pickup",
  encryptParcelDropoffPin: () => "encrypted-dropoff",
}));
vi.mock("@/lib/notify", () => ({ notifyParcelEvent: mocks.notifyParcelEvent }));

const parcelResult = {
  id: "parcel-1",
  service_number: "P-000001",
  status: "requested",
  fare_cents: 3_600,
  payment_status: "pending",
};

beforeEach(() => {
  vi.clearAllMocks();
  const parcelQuery = {
    select: mocks.select,
    insert: mocks.insert,
    update: mocks.update,
    eq: mocks.eq,
    single: mocks.single,
  };
  mocks.select.mockReturnValue(parcelQuery);
  mocks.insert.mockReturnValue(parcelQuery);
  mocks.update.mockReturnValue(parcelQuery);
  mocks.eq.mockReturnValue({ error: null });
  mocks.single.mockResolvedValue({ data: parcelResult, error: null });
  mocks.from.mockImplementation((table: string) => {
    if (table === "profiles") {
      const profileQuery = {
        select: vi.fn(),
        eq: vi.fn(),
        single: vi.fn().mockResolvedValue({
          data: { full_name: "Amahle Mokoena", phone_e164: "+27821234567" },
          error: null,
        }),
      };
      profileQuery.select.mockReturnValue(profileQuery);
      profileQuery.eq.mockReturnValue(profileQuery);
      return profileQuery;
    }
    return parcelQuery;
  });
  mocks.rpc.mockResolvedValue({ error: null });
  mocks.createSignedUrl.mockResolvedValue({ error: null });
  mocks.notifyParcelEvent.mockResolvedValue(undefined);
  mocks.supabaseAdmin.mockReturnValue({
    from: mocks.from,
    rpc: mocks.rpc,
    storage: { from: () => ({ createSignedUrl: mocks.createSignedUrl }) },
  });
});

describe("WhatsApp parcel checkout", () => {
  it("debits the wallet through the transactional parcel payment RPC before notifying", async () => {
    const result = await createWhatsAppParcel("customer-1", "https://app.getfetcha.co.za", {
      parcelSize: "small",
      description: "Documents in an envelope",
      pickupAddress: "1 Main Street, Cape Town",
      pickupLat: -33.9249,
      pickupLng: 18.4241,
      dropoffAddress: "2 Long Street, Cape Town",
      dropoffLat: -33.925,
      dropoffLng: 18.425,
      recipientName: "Neo Mokoena",
      recipientPhone: "+27831234567",
      imagePaths: ["customer-1/whatsapp/photo.jpg"],
      paymentOption: "wallet",
    });

    expect(result.parcel.id).toBe("parcel-1");
    expect(mocks.rpc).toHaveBeenCalledWith("pay_parcel_with_wallet", {
      p_customer: "customer-1",
      p_parcel: "parcel-1",
    });
    expect(mocks.notifyParcelEvent).toHaveBeenCalledWith("parcel-1", "requested", { pickupPin: expect.stringMatching(/^\d{6}$/) });
  });

  it("cancels the unpaid parcel when the wallet has insufficient spendable balance", async () => {
    mocks.rpc.mockResolvedValue({ error: { message: "wallet_insufficient_funds" } });

    await expect(createWhatsAppParcel("customer-1", "https://app.getfetcha.co.za", {
      parcelSize: "small",
      description: "Documents in an envelope",
      pickupAddress: "1 Main Street, Cape Town",
      pickupLat: -33.9249,
      pickupLng: 18.4241,
      dropoffAddress: "2 Long Street, Cape Town",
      dropoffLat: -33.925,
      dropoffLng: 18.425,
      recipientName: "Neo Mokoena",
      recipientPhone: "+27831234567",
      imagePaths: ["customer-1/whatsapp/photo.jpg"],
      paymentOption: "wallet",
    })).rejects.toThrow("wallet balance is too low");

    expect(mocks.update).toHaveBeenCalledWith({ status: "cancelled", payment_status: "failed" });
    expect(mocks.notifyParcelEvent).not.toHaveBeenCalled();
  });

  it("reports notification failure without implying that an already-paid parcel failed", async () => {
    mocks.notifyParcelEvent.mockRejectedValue(new Error("queue unavailable"));

    const result = await createWhatsAppParcel("customer-1", "https://app.getfetcha.co.za", {
      parcelSize: "small",
      description: "Documents in an envelope",
      pickupAddress: "1 Main Street, Cape Town",
      pickupLat: -33.9249,
      pickupLng: 18.4241,
      dropoffAddress: "2 Long Street, Cape Town",
      dropoffLat: -33.925,
      dropoffLng: 18.425,
      recipientName: "Neo Mokoena",
      recipientPhone: "+27831234567",
      imagePaths: ["customer-1/whatsapp/photo.jpg"],
      paymentOption: "wallet",
    });

    expect(result.parcel.id).toBe("parcel-1");
    expect(result.notificationWarning).toContain("WhatsApp updates could not be queued");
  });
});
