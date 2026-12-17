import { z } from "zod";
import { VendorOptionGroupsSchema } from "@/lib/vendor-menu-options";

export const VendorMenuCreateSchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(500).default(""),
  menuCategory: z.string().trim().min(1).max(40).default("Other"),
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
