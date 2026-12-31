import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireRole: vi.fn(),
  supabaseAdmin: vi.fn(),
  categoryQuery: {
    select: vi.fn(),
    eq: vi.fn(),
    maybeSingle: vi.fn(),
  },
  subcategoryQuery: {
    select: vi.fn(),
    eq: vi.fn(),
    maybeSingle: vi.fn(),
  },
  productQuery: {
    insert: vi.fn(),
    select: vi.fn(),
    maybeSingle: vi.fn(),
  },
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ requireRole: mocks.requireRole }));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: mocks.supabaseAdmin }));

import { POST } from "@/app/api/admin/shop-catalogue/route";

const departmentId = "00000000-0000-4000-8000-000000000001";
const categoryId = "00000000-0000-4000-8000-000000000002";
const subcategoryId = "00000000-0000-4000-8000-000000000003";

function request() {
  return new Request("http://localhost/api/admin/shop-catalogue", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      action: "product",
      product: {
        name: "Test item",
        priceCents: 100,
        departmentId,
        categoryId,
        subcategoryId,
      },
    }),
  });
}

describe("admin catalogue product hierarchy assignment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireRole.mockResolvedValue({ id: "admin-id" });
    mocks.categoryQuery.select.mockReturnThis();
    mocks.categoryQuery.eq.mockReturnThis();
    mocks.categoryQuery.maybeSingle.mockResolvedValue({
      data: { department_id: departmentId },
      error: null,
    });
    mocks.subcategoryQuery.select.mockReturnThis();
    mocks.subcategoryQuery.eq.mockReturnThis();
    mocks.subcategoryQuery.maybeSingle.mockResolvedValue({
      data: { category_id: categoryId },
      error: null,
    });
    mocks.productQuery.insert.mockReturnValue(mocks.productQuery);
    mocks.productQuery.select.mockReturnValue(mocks.productQuery);
    mocks.productQuery.maybeSingle.mockResolvedValue({
      data: { id: "00000000-0000-4000-8000-000000000010" },
      error: null,
    });
    mocks.supabaseAdmin.mockReturnValue({
      from: (table: string) => {
        if (table === "shop_catalogue_categories") return mocks.categoryQuery;
        if (table === "shop_catalogue_subcategories") return mocks.subcategoryQuery;
        if (table === "shop_catalogue_products") return mocks.productQuery;
        throw new Error(`Unexpected table: ${table}`);
      },
    });
  });

  it("persists the selected subcategory with its department and category", async () => {
    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(mocks.productQuery.insert).toHaveBeenCalledWith(expect.objectContaining({
      department_id: departmentId,
      category_id: categoryId,
      subcategory_id: subcategoryId,
    }));
  });

  it("rejects a subcategory that does not belong to the selected category", async () => {
    mocks.subcategoryQuery.maybeSingle.mockResolvedValue({
      data: { category_id: "00000000-0000-4000-8000-000000000004" },
      error: null,
    });

    const response = await POST(request());

    expect(response.status).toBe(400);
    expect(mocks.productQuery.insert).not.toHaveBeenCalled();
  });
});
