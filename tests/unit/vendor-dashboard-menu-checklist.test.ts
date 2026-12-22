import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireVendor: vi.fn(),
  vendorCategorySlugs: vi.fn(),
  supabaseAdmin: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ requireVendor: mocks.requireVendor }));
vi.mock("@/lib/vendor-menu-access", () => ({ vendorCategorySlugs: mocks.vendorCategorySlugs }));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: mocks.supabaseAdmin }));
vi.mock("@/lib/notify", () => ({ advanceVendorOrderQueue: vi.fn() }));

import { GET } from "@/app/api/vendor/dashboard/route";

type QueryResult = { data: unknown; error: null; count?: number };

class QueryBuilder implements PromiseLike<QueryResult> {
  private fields = "";
  private readonly filters: [string, unknown][] = [];

  constructor(private readonly table: string) {}

  select(fields: string) {
    this.fields = fields;
    return this;
  }

  eq(column: string, value: unknown) {
    this.filters.push([column, value]);
    return this;
  }

  is(column: string, value: unknown) {
    this.filters.push([column, value]);
    return this;
  }

  not(column: string, operator: string, value: unknown) {
    this.filters.push([column, `${operator}:${String(value)}`]);
    return this;
  }

  gte(column: string, value: unknown) {
    this.filters.push([column, value]);
    return this;
  }

  in(column: string, values: unknown[]) {
    this.filters.push([column, values]);
    return this;
  }

  maybeSingle() {
    return Promise.resolve({ data: null, error: null });
  }

  single() {
    return Promise.resolve({ data: { available_cents: 0, pending_cents: 0 }, error: null });
  }

  private result(): QueryResult {
    if (this.table === "products" && this.fields.includes("product_images!inner(id)")) {
      const filtersOnAvailability = this.filters.some(([column]) => column === "is_available");
      return { data: null, error: null, count: filtersOnAvailability ? 0 : 1 };
    }
    if (this.table === "vendor_hours") return { data: null, error: null, count: 1 };
    if (this.table === "orders") return { data: [], error: null };
    return { data: null, error: null, count: 0 };
  }

  then<TResult1 = QueryResult, TResult2 = never>(
    onfulfilled?: ((value: QueryResult) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return Promise.resolve(this.result()).then(onfulfilled, onrejected);
  }
}

describe("vendor menu setup checklist", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireVendor.mockResolvedValue({
      vendor: {
        id: "vendor-id",
        category_id: "local-markets-id",
        department: "gardens_local_market",
        status: "draft",
        legal_signature_timestamp: null,
        agreed_to_vendor_terms: false,
        agreed_to_food_safety: false,
        last_stock_update_timestamp: null,
      },
    });
    mocks.vendorCategorySlugs.mockResolvedValue(["local-markets"]);
    mocks.supabaseAdmin.mockReturnValue({
      from: (table: string) => new QueryBuilder(table),
      rpc: () => ({ single: () => Promise.resolve({ data: null, error: null }) }),
    });
  });

  it("checks off a Local Markets item with a photo even while its stock is zero", async () => {
    const response = await GET();
    const body = await response.json() as {
      completeness?: { items?: boolean };
      dailyStockStatus?: { requiresDailyStock?: boolean };
    };

    expect(response.status).toBe(200);
    expect(body.completeness?.items).toBe(true);
    expect(body.dailyStockStatus?.requiresDailyStock).toBe(true);
  });
});
