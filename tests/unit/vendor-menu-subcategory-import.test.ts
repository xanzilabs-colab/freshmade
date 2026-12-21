import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireVendor: vi.fn(),
  vendorCategorySlugs: vi.fn(),
  supabaseAdmin: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ requireVendor: mocks.requireVendor }));
vi.mock("@/lib/vendor-menu-access", () => ({ vendorCategorySlugs: mocks.vendorCategorySlugs }));
vi.mock("@/lib/vendor-menu-policy", () => ({ canManageManualMenu: () => true }));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: mocks.supabaseAdmin }));

import { POST } from "@/app/api/vendor/menu/import/route";

const subcategoryId = "00000000-0000-4000-8000-000000000003";

describe("vendor menu JSON subcategory assignment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireVendor.mockResolvedValue({ vendor: { id: "vendor-id", category_id: "category-id" } });
    mocks.vendorCategorySlugs.mockResolvedValue(["manual-menu"]);
    mocks.rpc.mockResolvedValue({ data: "product-id", error: null });
    mocks.supabaseAdmin.mockReturnValue({ rpc: mocks.rpc });
  });

  it("persists the selected catalogue subcategory for each imported menu item", async () => {
    const response = await POST(new Request("http://localhost/api/vendor/menu/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        items: [{ name: "Chicken Kotas", priceCents: 7_700, subcategoryId }],
      }),
    }));

    expect(response.status).toBe(201);
    expect(mocks.rpc).toHaveBeenCalledWith("save_vendor_menu_item", expect.objectContaining({
      p_product: expect.objectContaining({ subcategory_id: subcategoryId }),
    }));
  });
});
