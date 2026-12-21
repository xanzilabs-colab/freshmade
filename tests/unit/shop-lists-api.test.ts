import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireCustomer: vi.fn(),
  supabaseAdmin: vi.fn(),
  insert: vi.fn(),
  select: vi.fn(),
  single: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ requireCustomer: mocks.requireCustomer }));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: mocks.supabaseAdmin }));

import { POST } from "@/app/api/shop-lists/route";

function request(body: Record<string, unknown>) {
  return new Request("http://localhost/api/shop-lists", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("Shop List creation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireCustomer.mockResolvedValue({ id: "customer-id" });
    mocks.insert.mockReturnValue({ select: mocks.select });
    mocks.select.mockReturnValue({ single: mocks.single });
    mocks.single.mockResolvedValue({
      data: { id: "list-id", name: "Errands", kind: "errands", status: "draft", budget_cents: null },
      error: null,
    });
    mocks.supabaseAdmin.mockReturnValue({
      from: (table: string) => {
        if (table !== "shop_lists") throw new Error(`Unexpected table: ${table}`);
        return { insert: mocks.insert };
      },
    });
  });

  it("omits a blank delivery-phone override so list creation works before the optional column is deployed", async () => {
    const response = await POST(request({ name: "Errands", kind: "errands" }));

    expect(response.status).toBe(201);
    expect(mocks.insert).toHaveBeenCalledWith({
      owner_id: "customer-id",
      name: "Errands",
      kind: "errands",
      budget_cents: null,
      source: "manual",
    });
  });

  it("returns an actionable error when a custom phone is requested before its migration", async () => {
    mocks.single.mockResolvedValue({
      data: null,
      error: { code: "PGRST204", message: "Could not find the 'delivery_phone_e164' column of 'shop_lists' in the schema cache" },
    });

    const response = await POST(request({ name: "Errands", kind: "errands", deliveryPhone: "+27821234567" }));
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(body.error).toContain("Leave the field blank");
  });
});
