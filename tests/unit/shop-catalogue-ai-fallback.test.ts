import { describe, expect, it, vi } from "vitest";
import { suggestCatalogueFieldsWithFallback } from "@/lib/shop-catalogue-ai-fallback";

describe("Shop catalogue AI fallbacks", () => {
  it("uses Gemini as the first protected server provider", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      candidates: [{
        content: {
          parts: [{
            text: JSON.stringify({
              suggestions: [{
                index: 0,
                brand: "White Star Super",
                sizeLabel: "1kg",
                department: "Maize",
                category: "White",
                subcategory: "Maize Meal",
              }],
            }),
          }],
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
    }, { gemini: "test-gemini-key", openRouter: "test-openrouter-key", groq: "test-groq-key" }, fetchMock);

    expect(result.provider).toBe("Gemini");
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(String(fetchMock.mock.calls[0][0])).toContain("gemini-3.5-flash-lite");
  });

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
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toMatchObject({ max_tokens: 4096 });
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

  it("ignores AI subcategories outside the exact active hierarchy", async () => {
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

    const result = await suggestCatalogueFieldsWithFallback({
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
    }, { groq: "test-groq-key" }, fetchMock);

    expect(result.suggestions[0].subcategory).toBeNull();
  });

  it("keeps valid batch suggestions when another product has an invalid subcategory", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      choices: [{
        message: {
          content: JSON.stringify({
            suggestions: [
              {
                index: 0,
                brand: "Example",
                sizeLabel: "750ml",
                department: "Liquor",
                category: "Wine",
                subcategory: "Not in catalogue",
              },
              {
                index: 1,
                brand: "Example",
                sizeLabel: "700ml",
                department: "Liquor",
                category: "Spirits",
                subcategory: "Whisky",
              },
            ],
          }),
        },
      }],
    }), { status: 200 }));

    const result = await suggestCatalogueFieldsWithFallback({
      products: [
        {
          index: 0,
          name: "Example Wine 750ml",
          brand: "Example",
          sizeLabel: "750ml",
          department: "Liquor",
          category: "Wine",
          subcategory: null,
        },
        {
          index: 1,
          name: "Example Whisky 700ml",
          brand: "Example",
          sizeLabel: "700ml",
          department: "Liquor",
          category: "Spirits",
          subcategory: null,
        },
      ],
      departments: ["Liquor"],
      categories: [
        { department: "Liquor", name: "Wine" },
        { department: "Liquor", name: "Spirits" },
      ],
      subcategories: [
        { department: "Liquor", category: "Wine", name: "White Wine" },
        { department: "Liquor", category: "Spirits", name: "Whisky" },
      ],
    }, { groq: "test-groq-key" }, fetchMock);

    expect(result.suggestions.map((suggestion) => suggestion.subcategory)).toEqual([null, "Whisky"]);
  });

  it("validates generated values against the requested attribute options", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      choices: [{
        message: {
          content: JSON.stringify({
            suggestions: [{
              index: 0,
              brand: "Example",
              sizeLabel: "750ml",
              department: "Liquor",
              category: "Wine",
              subcategory: "Sparkling",
              attributes: { packaging: "Bottle" },
            }],
          }),
        },
      }],
    }), { status: 200 }));

    const result = await suggestCatalogueFieldsWithFallback({
      products: [{
        index: 0,
        name: "Example Sparkling Wine 750ml",
        brand: "Example",
        sizeLabel: "750ml",
        department: "Liquor",
        category: "Wine",
        subcategory: "Sparkling",
        attributeFields: [{ key: "packaging", label: "Packaging", options: ["Bottle", "Can", "Box"] }],
      }],
      departments: ["Liquor"],
      categories: [{ department: "Liquor", name: "Wine" }],
      subcategories: [{ department: "Liquor", category: "Wine", name: "Sparkling" }],
    }, { groq: "test-groq-key" }, fetchMock);

    expect(result.suggestions[0].attributes).toEqual({ packaging: "Bottle" });
    const request = JSON.parse(String(fetchMock.mock.calls[0][1]?.body)) as { messages: Array<{ content: string }> };
    expect(request.messages[0].content).toContain("attributeFields");
    expect(request.messages[0].content).toContain("Never guess dietary, packaging, sweetness");
  });

  it("keeps the complete 1,260-subcategory hierarchy compact enough for provider requests", async () => {
    const departments = Array.from({ length: 33 }, (_, index) => `Department ${index}`);
    const categories = Array.from({ length: 323 }, (_, index) => ({
      department: departments[index % departments.length],
      name: `Category ${index}`,
    }));
    const subcategories = Array.from({ length: 1_260 }, (_, index) => {
      const category = categories[index % categories.length];
      return { department: category.department, category: category.name, name: `Subcategory ${index}` };
    });
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      choices: [{
        message: {
          content: JSON.stringify({
            suggestions: [{
              index: 0,
              brand: "White Star Super",
              sizeLabel: "1kg",
              department: "Department 0",
              category: "Category 0",
              subcategory: "Subcategory 0",
            }],
          }),
        },
      }],
    }), { status: 200 }));

    await suggestCatalogueFieldsWithFallback({
      products: [{
        index: 0,
        name: "White Star Super Maize Meal 1kg",
        brand: "White Star Super",
        sizeLabel: "1kg",
        department: "Department 0",
        category: "Category 0",
        subcategory: "Subcategory 0",
      }],
      departments,
      categories,
      subcategories,
    }, { groq: "test-groq-key" }, fetchMock);

    const request = JSON.parse(String(fetchMock.mock.calls[0][1]?.body)) as {
      messages: Array<{ content: string }>;
    };
    expect(request.messages[0].content.length).toBeLessThan(65_536);
    expect(request.messages[0].content).toContain("Subcategory 1259");
  });
});
