import { z } from "zod";
import { VendorOptionGroupsSchema } from "@/lib/vendor-menu-options";

const BarcodeSchema = z.string().regex(/^\d{8}$|^\d{12}$|^\d{13}$|^\d{14}$/).nullable().default(null);
const BarcodeSourceSchema = z.enum([
  "own-catalogue",
  "upcitemdb",
  "open-products-facts",
  "open-food-facts",
  "open-beauty-facts",
  "open-pet-food-facts",
]).nullable().default(null);
const OptionalBarcodeSchema = z.string().regex(/^\d{8}$|^\d{12}$|^\d{13}$|^\d{14}$/).nullable().optional();
const OptionalBarcodeSourceSchema = z.enum([
  "own-catalogue",
  "upcitemdb",
  "open-products-facts",
  "open-food-facts",
  "open-beauty-facts",
  "open-pet-food-facts",
]).nullable().optional();

export const VendorMenuCreateSchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(500).default(""),
  barcode: BarcodeSchema,
  barcodeSource: BarcodeSourceSchema,
  menuCategory: z.string().trim().min(1).max(40).default("Other"),
  subcategoryId: z.string().uuid(),
  priceCents: z.number().int().min(1).max(1_000_000),
  trackStock: z.boolean().default(false),
  stockCount: z.number().int().min(0).max(10000).nullable().default(null),
  lowStockThreshold: z.number().int().min(0).max(10000).nullable().default(null),
  readyNow: z.boolean().default(false),
  prepMinutes: z.number().int().min(1).max(240).nullable().default(null),
  availableForDelivery: z.boolean().default(true),
  availableForCollection: z.boolean().default(true),
  isAvailable: z.boolean().default(true),
  optionGroups: VendorOptionGroupsSchema.default([]),
}).refine((value) => value.availableForDelivery || value.availableForCollection, {
  message: "Choose delivery, collection, or both for this item.",
});

export const LocalMarketMenuSchema = z.object({
  localMarketCategoryId: z.string().uuid(),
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
  if (value.bundleType === "single") {
    if (value.bundleValue !== null || value.bundleUnit !== null) {
      context.addIssue({
        code: "custom",
        message: "Single items do not need a quantity or unit.",
        path: ["bundleValue"],
      });
    }
    return;
  }
  if (value.bundleType === "weight") {
    if (value.bundleValue === null || Math.round(value.bundleValue * 1000) !== value.bundleValue * 1000
      || (value.bundleUnit !== "g" && value.bundleUnit !== "kg")) {
      context.addIssue({
        code: "custom",
        message: "Enter a weight and choose grams or kilograms.",
        path: ["bundleValue"],
      });
    }
    return;
  }
  if (value.bundleValue === null || !Number.isInteger(value.bundleValue)
    || !["pieces", "bunches", "bags", "bundles"].includes(value.bundleUnit ?? "")) {
    context.addIssue({
      code: "custom",
      message: "Enter a whole quantity and choose a bundle unit.",
      path: ["bundleValue"],
    });
  }
});

export const ButcheryMenuSchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(500).default(""),
  departmentId: z.string().uuid(),
  categoryId: z.string().uuid(),
  subcategoryId: z.string().uuid().nullable().default(null),
  sellingUnit: z.enum(["pack", "kg"]),
  priceCents: z.number().int().min(1).max(1_000_000),
  stockCount: z.number().int().min(0).max(10000),
  lowStockThreshold: z.number().int().min(0).max(10000).default(5),
  isAvailable: z.boolean().default(true),
  availableForDelivery: z.boolean().default(true),
  availableForCollection: z.boolean().default(true),
  barcode: OptionalBarcodeSchema,
  barcodeSource: OptionalBarcodeSourceSchema,
  attributes: z.record(z.string(), z.string().trim().max(100)).default({}),
  optionGroups: VendorOptionGroupsSchema.default([]),
}).refine((value) => value.availableForDelivery || value.availableForCollection, {
  message: "Choose delivery, collection, or both for this item.",
});

export const ElectronicsMenuSchema = z.object({
  groupId: z.string().uuid(),
  productTypeId: z.string().uuid(),
  brand: z.string().trim().min(1).max(100),
  modelName: z.string().trim().max(80).default(""),
  description: z.string().trim().max(500).default(""),
  barcode: BarcodeSchema,
  barcodeSource: BarcodeSourceSchema,
  priceCents: z.number().int().min(1).max(1_000_000),
  isAvailable: z.boolean().default(true),
  availableForDelivery: z.boolean().default(true),
  availableForCollection: z.boolean().default(true),
}).refine((value) => value.availableForDelivery || value.availableForCollection, {
  message: "Choose delivery, collection, or both for this item.",
});
