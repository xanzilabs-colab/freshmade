import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@/lib/supabase/browser", () => ({
  supabaseBrowser: () => ({ functions: { invoke: mocks.invoke } }),
}));

import { suggestCatalogueFields } from "@/lib/shop-catalogue-gemini";

const product = {
  name: "White Star Super Maize Meal 1kg",
  brand: null,
  sizeLabel: null,
  department: null,
  category: null,
  subcategory: null,
};
const departments = ["Maize"];
const categories = [{ department: "Maize", name: "White" }];
const suggestions = [{
  index: 0,
  brand: "White Star Super",
  sizeLabel: "1kg",
  department: "Maize",
  category: "White",
  subcategory: "Maize Meal",
}];
const subcategories = [{ department: "Maize", category: "White", name: "Maize Meal" }];

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  mocks.invoke.mockReset();
});

describe("catalogue enrichment failover", () => {
  it("uses the protected server fallback before the Edge Function", async () => {
    mocks.invoke.mockResolvedValue({
      data: null,
      error: {
        message: "Edge Function returned a non-2xx status code",
        context: new Response(JSON.stringify({ error: "Temporary Edge Function failure." }), { status: 403 }),
      },
    });
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      suggestions,
      provider: "Groq",
    }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(suggestCatalogueFields([product], departments, categories, subcategories)).resolves.toEqual({
      suggestions,
      provider: "Groq",
    });
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(String(fetchMock.mock.calls[0][0])).toBe("/api/admin/shop-catalogue-enrich");
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it("uses the Edge Function when the protected server fallback fails", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      error: "OpenRouter and Groq quota exhausted.",
    }), { status: 503 })));
    mocks.invoke.mockResolvedValue({
      data: { suggestions },
      error: null,
    });

    await expect(suggestCatalogueFields([product], departments, categories, subcategories)).resolves.toEqual({
      suggestions,
      provider: "Gemini",
    });
    expect(mocks.invoke).toHaveBeenCalledOnce();
  });

  it("reports both provider failures when the fallback also fails", async () => {
    mocks.invoke.mockResolvedValue({
      data: null,
      error: {
        message: "Edge Function returned a non-2xx status code",
        context: new Response(JSON.stringify({ error: "Gemini quota exhausted." }), { status: 500 }),
      },
    });
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      error: "OpenRouter and Groq quota exhausted.",
    }), { status: 503 })));

    await expect(suggestCatalogueFields([product], departments, categories, subcategories))
      .rejects.toThrow("Fallback AI failed: OpenRouter and Groq quota exhausted. Gemini Edge Function failed: Gemini quota exhausted.");
  });

  it("uses the protected server fallback when the Edge Function hangs", async () => {
    vi.useFakeTimers();
    mocks.invoke.mockReturnValue(new Promise(() => {}));
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      suggestions,
      provider: "Groq",
    }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const result = suggestCatalogueFields([product], departments, categories, subcategories);
    await vi.advanceTimersByTimeAsync(15_000);

    await expect(result).resolves.toEqual({ suggestions, provider: "Groq" });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("splits large files into requests of at most 16 products and preserves indexes", async () => {
    const products = Array.from({ length: 35 }, (_, index) => ({
      ...product,
      name: `Product ${index}`,
    }));
    mocks.invoke.mockImplementation(async (_functionName: string, options: { body: { products: Array<{ index: number }> } }) => ({
      data: {
        suggestions: options.body.products.map(({ index }) => ({
          index,
          brand: null,
          sizeLabel: null,
          department: null,
          category: null,
          subcategory: null,
        })),
      },
      error: null,
    }));

    const result = await suggestCatalogueFields(products, departments, categories, subcategories);

    expect(mocks.invoke).toHaveBeenCalledTimes(3);
    expect(mocks.invoke.mock.calls.map(([, options]) => options.body.products.length)).toEqual([16, 16, 3]);
    expect(result.suggestions).toHaveLength(35);
    expect(result.suggestions.map((suggestion) => suggestion.index)).toEqual(Array.from({ length: 35 }, (_, index) => index));
  });

  it("requests only missing relevant attributes and accepts exact option values", async () => {
    const productWithAttributes = {
      ...product,
      brand: "Example",
      sizeLabel: "750ml",
      department: "Liquor",
      category: "Wine",
      subcategory: "Sparkling",
      attributes: { pack: "6 pack" },
      attributeFields: [
        { key: "packaging", label: "Packaging", options: ["Bottle", "Can", "Box"] },
        { key: "pack", label: "Pack", options: ["Single", "6 pack", "Case"] },
        { key: "sweetness", label: "Sweetness", options: ["Dry", "Semi-sweet", "Sweet"] },
      ],
    };
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      suggestions: [{
        index: 0,
        brand: "Example",
        sizeLabel: "750ml",
        department: "Liquor",
        category: "Wine",
        subcategory: "Sparkling",
        attributes: { packaging: "Bottle", sweetness: null },
      }],
      provider: "Groq",
    }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await suggestCatalogueFields([productWithAttributes], departments, categories, subcategories);

    expect(result.suggestions[0].attributes).toEqual({ packaging: "Bottle", sweetness: null });
    const request = JSON.parse(String(fetchMock.mock.calls[0][1]?.body)) as {
      products: Array<{ attributeFields: Array<{ key: string }> }>;
    };
    expect(request.products[0].attributeFields.map((field) => field.key)).toEqual(["packaging", "sweetness"]);
  });

  it("does not call AI for products whose core fields and relevant attributes are already specified", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);
    const completeProduct = {
      ...product,
      brand: "Example",
      sizeLabel: "750ml",
      department: "Liquor",
      category: "Wine",
      subcategory: "Sparkling",
      attributes: { packaging: "Bottle" },
      attributeFields: [{ key: "packaging", label: "Packaging", options: ["Bottle", "Can", "Box"] }],
    };

    await expect(suggestCatalogueFields([completeProduct], departments, categories, subcategories)).resolves.toEqual({
      suggestions: [],
      provider: "Gemini",
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it("sends empty and not-specified core fields to AI as missing", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      suggestions: [{
        index: 0,
        brand: "White Star",
        sizeLabel: "1kg",
        department: "Maize",
        category: "White",
        subcategory: "Maize Meal",
      }],
      provider: "Groq",
    }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await suggestCatalogueFields([{
      ...product,
      brand: "",
      sizeLabel: "Not specified",
      department: "",
      category: "",
      subcategory: "",
    }], departments, categories, subcategories);

    const request = JSON.parse(String(fetchMock.mock.calls[0][1]?.body)) as {
      products: Array<Record<string, unknown>>;
    };
    expect(request.products[0]).toMatchObject({
      brand: null,
      sizeLabel: null,
      department: null,
      category: null,
      subcategory: null,
    });
  });
});
