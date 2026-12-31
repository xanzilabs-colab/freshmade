import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireVendor: vi.fn(),
  vendorCategorySlugs: vi.fn(),
  canLookupProductBarcodes: vi.fn(),
  supabaseAdmin: vi.fn(),
  from: vi.fn(),
  fetch: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ requireVendor: mocks.requireVendor }));
vi.mock("@/lib/vendor-menu-access", () => ({ vendorCategorySlugs: mocks.vendorCategorySlugs }));
vi.mock("@/lib/vendor-menu-policy", () => ({ canLookupProductBarcodes: mocks.canLookupProductBarcodes }));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: mocks.supabaseAdmin }));

import { NextRequest } from "next/server";
import { GET } from "@/app/api/barcode-lookup/route";

const barcode = "6001052001049";

describe("barcode lookup route", () => {
  let cacheQuery: {
    select: ReturnType<typeof vi.fn>;
    eq: ReturnType<typeof vi.fn>;
    is: ReturnType<typeof vi.fn>;
    maybeSingle: ReturnType<typeof vi.fn>;
    upsert: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    cacheQuery = {
      select: vi.fn(),
      eq: vi.fn(),
      is: vi.fn(),
      maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
      upsert: vi.fn().mockResolvedValue({ error: null }),
    };
    cacheQuery.select.mockReturnValue(cacheQuery);
    cacheQuery.eq.mockReturnValue(cacheQuery);
    cacheQuery.is.mockReturnValue(cacheQuery);
    mocks.from.mockReturnValue(cacheQuery);
    mocks.supabaseAdmin.mockReturnValue({ from: mocks.from });
    mocks.requireVendor.mockResolvedValue({ vendor: { id: "vendor-1", category_id: "food-category" } });
    mocks.vendorCategorySlugs.mockResolvedValue(["bakeries-cafes"]);
    mocks.canLookupProductBarcodes.mockReturnValue(true);
    vi.stubGlobal("fetch", mocks.fetch);
    vi.spyOn(console, "info").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("returns not found only after every provider completed successfully without a match", async () => {
    mocks.fetch
      .mockResolvedValueOnce(new Response(
        '{"status":"failure","result":{"id":"product_not_found"}}',
        { status: 404, headers: { "Content-Type": "application/json" } },
      ))
      .mockResolvedValueOnce(new Response(
        '{"status":"failure","result":{"id":"product_not_found"}}',
        { status: 404, headers: { "Content-Type": "application/json" } },
      ))
      .mockResolvedValueOnce(new Response(
        '{"status":0,"status_verbose":"product not found"}',
        { status: 404, headers: { "Content-Type": "application/json" } },
      ))
      .mockResolvedValueOnce(new Response(
        '{"status":"failure","result":{"id":"product_not_found"}}',
        { status: 404, headers: { "Content-Type": "application/json" } },
      ))
      .mockResolvedValueOnce(Response.json({ code: "OK", total: 0, items: [] }));

    const response = await GET(new NextRequest(`https://vendor.example/api/barcode-lookup?barcode=${barcode}`));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ found: false, barcode });
    expect(mocks.fetch).toHaveBeenCalledTimes(5);
  });

  it("returns a distinct API error and logs each raw provider response with its status", async () => {
    mocks.fetch
      .mockResolvedValueOnce(new Response('{"status":"failure","result":{"id":"product_not_found"}}', { status: 404 }))
      .mockResolvedValueOnce(new Response('{"status":"failure","result":{"id":"product_not_found"}}', { status: 404 }))
      .mockResolvedValueOnce(new Response('{"status":0}', { status: 404 }))
      .mockResolvedValueOnce(new Response('{"status":"failure","result":{"id":"product_not_found"}}', { status: 404 }))
      .mockResolvedValueOnce(new Response('{"code":"TOO_FAST","message":"Please slow down!"}', { status: 429 }));

    const response = await GET(new NextRequest(`https://vendor.example/api/barcode-lookup?barcode=${barcode}`));
    const body = await response.json() as { error: string; barcode: string };

    expect(response.status).toBe(502);
    expect(body.barcode).toBe(barcode);
    expect(body.error).toContain("could not be completed");
    expect(console.info).toHaveBeenCalledWith("Barcode lookup provider response", expect.objectContaining({
      barcode,
      provider: "upcitemdb",
      status: 429,
      response: '{"code":"TOO_FAST","message":"Please slow down!"}',
    }));
  });
});
