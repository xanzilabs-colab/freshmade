import { z } from "zod";

export const LIVESTOCK_CATEGORY_SLUGS = ["live-chicken", "goat", "sheep"] as const;
export const LIVESTOCK_COLORS = ["white", "brown"] as const;

export const LivestockMenuSchema = z.object({
  livestockCategoryId: z.string().uuid(),
  livestockColor: z.enum(LIVESTOCK_COLORS).nullable(),
  bundleType: z.enum(["single", "weight", "count"]),
  bundleValue: z.number().positive().max(9999).nullable(),
  bundleUnit: z.enum(["g", "kg", "pieces", "bunches", "bags", "bundles"]).nullable(),
  priceCents: z.number().int().min(1).max(1_000_000),
  isAvailable: z.boolean().default(true),
  availableForDelivery: z.boolean().default(true),
  availableForCollection: z.boolean().default(true),
}).superRefine((value, context) => {
  if (!value.availableForDelivery && !value.availableForCollection) {
    context.addIssue({
      code: "custom",
      message: "Choose delivery, collection, or both for this item.",
      path: ["availableForDelivery"],
    });
  }
  const bundleError = livestockBundleError({
    type: value.bundleType,
    value: value.bundleValue,
    unit: value.bundleUnit,
  });
  if (bundleError) {
    context.addIssue({
      code: "custom",
      message: bundleError,
      path: ["bundleValue"],
    });
  }
});

export type LivestockColor = typeof LIVESTOCK_COLORS[number];
export type LivestockBundleType = "single" | "weight" | "count";

export function livestockColorError(categorySlug: string, color: LivestockColor | null): string | null {
  if (categorySlug === "live-chicken") {
    return color ? null : "Choose White or Brown for live chickens.";
  }
  return color ? "Colour is only available for live chickens." : null;
}

export function livestockBundleError(bundle: {
  type: LivestockBundleType;
  value: number | null;
  unit: string | null;
}): string | null {
  if (bundle.type === "single") {
    return bundle.value === null && bundle.unit === null ? null : "Single items do not need a quantity or unit.";
  }
  if (bundle.type === "weight") {
    return bundle.value !== null && Math.round(bundle.value * 1000) === bundle.value * 1000
      && (bundle.unit === "g" || bundle.unit === "kg")
      ? null
      : "Enter a weight and choose grams or kilograms.";
  }
  return bundle.value !== null && Number.isInteger(bundle.value)
    && ["pieces", "bunches", "bags", "bundles"].includes(bundle.unit ?? "")
    ? null
    : "Enter a whole quantity and choose a bundle unit.";
}

export function livestockListingName(
  categoryName: string,
  color: LivestockColor | null,
  bundle: { type: LivestockBundleType; value: number | null; unit: string | null },
): string {
  const quantity = bundle.type === "single"
    ? "Single"
    : `${new Intl.NumberFormat("en-ZA", { maximumFractionDigits: 3 }).format(bundle.value ?? 0)} ${bundle.unit ?? ""}`.trim();
  return [categoryName, color ? color[0].toLocaleUpperCase() + color.slice(1) : null, quantity]
    .filter(Boolean)
    .join(" · ");
}
