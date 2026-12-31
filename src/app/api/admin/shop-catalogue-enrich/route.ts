import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { suggestCatalogueFieldsWithFallback } from "@/lib/shop-catalogue-ai-fallback";

export const maxDuration = 60;

const Input = z.object({
  products: z.array(z.object({
    index: z.number().int(),
    name: z.string().trim().min(1).max(160),
    description: z.string().max(1_000).nullable().optional(),
    brand: z.string().max(100).nullable(),
    sizeLabel: z.string().max(80).nullable(),
    department: z.string().max(120).nullable(),
    category: z.string().max(120).nullable(),
    subcategory: z.string().max(160).nullable(),
    attributeFields: z.array(z.object({
      key: z.string().trim().min(1).max(50),
      label: z.string().trim().min(1).max(80),
      options: z.array(z.string().max(100)).max(100).optional(),
    })).max(30).default([]),
  })).min(1).max(200),
  departments: z.array(z.string().max(120)).max(200),
  categories: z.array(z.object({
    department: z.string().max(120),
    name: z.string().max(120),
  })).max(500),
  subcategories: z.array(z.object({
    department: z.string().max(120),
    category: z.string().max(120),
    name: z.string().max(160),
  })).max(2_000),
}).superRefine((input, context) => {
  if (new Set(input.products.map((product) => product.index)).size !== input.products.length) {
    context.addIssue({ code: "custom", path: ["products"], message: "Product indexes must be unique." });
  }
});

export async function POST(request: Request) {
  try {
    await requireRole("admin");
    const input = Input.parse(await request.json());
    const result = await suggestCatalogueFieldsWithFallback(input, {
      gemini: process.env.GEMINI_API_KEY,
      openRouter: process.env.OPENROUTER_API_KEY,
      groq: process.env.GROQ_API_KEY,
    }).catch((error: unknown) => {
      throw new HttpError(503, error instanceof Error ? error.message : "Fallback AI providers could not fill catalogue fields.");
    });
    return Response.json(result, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}
