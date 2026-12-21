import { describe, expect, it, vi } from "vitest";
import { suggestCatalogueFieldsWithFallback } from "@/lib/shop-catalogue-ai-fallback";

describe("Shop catalogue AI fallbacks", () => {
  it("uses Groq when OpenRouter is unavailable and validates the catalogue assignment", async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "Temporarily unavailable." } }), { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "Still unavailable." } }), { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        choices: [{
          message: {
            content: JSON.stringify({
              suggestions: [{
                index: 0,
                brand: "White Star Super",
                sizeLabel: "1kg",
                department: "Maize",
                category: "White",
                subcategory: "Maize Meal",
              }],
            }),
          },
        }],
      }), { status: 200 }));

    const result = await suggestCatalogueFieldsWithFallback({
      products: [{
        index: 0,
        name: "White Star Super Maize Meal 1kg",
        brand: null,
        sizeLabel: null,
        department: null,
        category: null,
        subcategory: null,
      }],
      departments: ["Maize"],
      categories: [{ department: "Maize", name: "White" }],
      subcategories: [{ department: "Maize", category: "White", name: "Maize Meal" }],
    }, { openRouter: "test-openrouter-key", groq: "test-groq-key" }, fetchMock);

    expect(result).toEqual({
      suggestions: [{
        index: 0,
        brand: "White Star Super",
        sizeLabel: "1kg",
        department: "Maize",
        category: "White",
        subcategory: "Maize Meal",
      }],
      provider: "Groq",
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(String(fetchMock.mock.calls[0][0])).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(String(fetchMock.mock.calls[1][0])).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(String(fetchMock.mock.calls[2][0])).toBe("https://api.groq.com/openai/v1/chat/completions");
  });

  it("retries Groq after a short token-rate cooldown", async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        error: { message: "Please try again in 0s." },
      }), { status: 429 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        choices: [{
          message: {
            content: JSON.stringify({
              suggestions: [{
                index: 0,
                brand: "White Star Super",
                sizeLabel: "1kg",
                department: "Maize",
                category: "White",
                subcategory: "Maize Meal",
              }],
            }),
          },
        }],
      }), { status: 200 }));

    const result = await suggestCatalogueFieldsWithFallback({
      products: [{
        index: 0,
        name: "White Star Super Maize Meal 1kg",
        brand: null,
        sizeLabel: null,
        department: null,
        category: null,
        subcategory: null,
      }],
      departments: ["Maize"],
      categories: [{ department: "Maize", name: "White" }],
      subcategories: [{ department: "Maize", category: "White", name: "Maize Meal" }],
    }, { groq: "test-groq-key" }, fetchMock);

    expect(result.provider).toBe("Groq");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("rejects AI subcategories outside the exact active hierarchy", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      choices: [{
        message: {
          content: JSON.stringify({
            suggestions: [{
              index: 0,
              brand: null,
              sizeLabel: null,
              department: "Maize",
              category: "White",
              subcategory: "Invalid Subcategory",
            }],
          }),
        },
      }],
    }), { status: 200 }));

    await expect(suggestCatalogueFieldsWithFallback({
      products: [{
        index: 0,
        name: "Maize Meal",
        brand: null,
        sizeLabel: null,
        department: null,
        category: null,
        subcategory: null,
      }],
      departments: ["Maize"],
      categories: [{ department: "Maize", name: "White" }],
      subcategories: [{ department: "Maize", category: "White", name: "Maize Meal" }],
    }, { groq: "test-groq-key" }, fetchMock)).rejects.toThrow(
      "The fallback model chose a subcategory outside the selected category.",
    );
  });
});
