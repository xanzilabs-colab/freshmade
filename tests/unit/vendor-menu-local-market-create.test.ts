import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireVendor: vi.fn(),
  vendorCategorySlugs: vi.fn(),
  localMarketProductCategories: vi.fn(),
  supabaseAdmin: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ requireVendor: mocks.requireVendor }));
vi.mock("@/lib/vendor-menu-access", () => ({ vendorCategorySlugs: mocks.vendorCategorySlugs }));
vi.mock("@/lib/vendor-menu-policy", () => ({ canManageManualMenu: () => true }));
vi.mock("@/lib/local-markets-server", () => ({
  localMarketProductCategories: mocks.localMarketProductCategories,
}));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: mocks.supabaseAdmin }));

import { POST } from "@/app/api/vendor/menu/route";

const categoryId = "e129fb57-56de-4d79-a632-e90bc49da6c4";

describe("Local Markets vendor menu creation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireVendor.mockResolvedValue({
      vendor: { id: "vendor-id", category_id: "category-id", department: "gardens_local_market" },
    });
    mocks.vendorCategorySlugs.mockResolvedValue(["local-markets"]);
    mocks.localMarketProductCategories.mockResolvedValue([{
      id: categoryId,
      slug: "local-market-atchar",
      name: "Atchar",
      parentCategoryId: "group-id",
      parentCategoryName: "Condiments",
    }]);
    mocks.rpc.mockResolvedValue({ data: "product-id", error: null });
    mocks.supabaseAdmin.mockReturnValue({ rpc: mocks.rpc });
  });

  it("creates a counted market item through the menu endpoint", async () => {
    const response = await POST(new Request("http://localhost/api/vendor/menu", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        localMarketCategoryId: categoryId,
        bundleType: "count",
        bundleValue: 5,
        bundleUnit: "pieces",
        priceCents: 2200,
        isAvailable: true,
        availableForDelivery: true,
        availableForCollection: true,
      }),
    }));

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ productId: "product-id" });
    expect(mocks.rpc).toHaveBeenCalledWith("save_vendor_menu_item", expect.objectContaining({
      p_product_id: null,
      p_vendor_id: "vendor-id",
      p_product: expect.objectContaining({
        name: "Atchar · 5 pieces",
        local_market_category_id: categoryId,
        market_bundle_type: "count",
        market_bundle_value: 5,
        market_bundle_unit: "pieces",
      }),
    }));
  });

  it("rejects a category that is not active for Local Markets", async () => {
    mocks.localMarketProductCategories.mockResolvedValue([]);
    const response = await POST(new Request("http://localhost/api/vendor/menu", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        localMarketCategoryId: categoryId,
        bundleType: "single",
        bundleValue: null,
        bundleUnit: null,
        priceCents: 2200,
      }),
    }));

    expect(response.status).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});
