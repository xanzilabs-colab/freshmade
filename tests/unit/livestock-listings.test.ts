import { describe, expect, it } from "vitest";
import {
  livestockBundleError,
  livestockColorError,
  livestockListingName,
  LivestockMenuSchema,
} from "@/lib/livestock-listings";

describe("livestock listings", () => {
  it("requires a chicken colour and rejects colour for other stock", () => {
    expect(livestockColorError("live-chicken", null)).toBe("Choose White or Brown for live chickens.");
    expect(livestockColorError("live-chicken", "white")).toBeNull();
    expect(livestockColorError("goat", "brown")).toBe("Colour is only available for live chickens.");
    expect(livestockColorError("sheep", null)).toBeNull();
  });

  it("validates unit quantities and preserves fractional weights only", () => {
    expect(livestockBundleError({ type: "single", value: null, unit: null })).toBeNull();
    expect(livestockBundleError({ type: "weight", value: 1.25, unit: "kg" })).toBeNull();
    expect(livestockBundleError({ type: "weight", value: 1.0001, unit: "kg" })).not.toBeNull();
    expect(livestockBundleError({ type: "count", value: 2, unit: "pieces" })).toBeNull();
    expect(livestockBundleError({ type: "count", value: 2.5, unit: "pieces" })).not.toBeNull();
  });

  it("builds a customer-facing name from the selected type, colour, and unit", () => {
    expect(livestockListingName("Live Chickens", "brown", { type: "count", value: 2, unit: "pieces" }))
      .toBe("Live Chickens · Brown · 2 pieces");
    expect(livestockListingName("Goats", null, { type: "single", value: null, unit: null }))
      .toBe("Goats · Single");
  });

  it("rejects listings without an order method and invalid counted bundles", () => {
    const base = {
      livestockCategoryId: "00000000-0000-4000-8000-000000000001",
      livestockColor: null,
      bundleType: "single",
      bundleValue: null,
      bundleUnit: null,
      priceCents: 100,
      availableForDelivery: false,
      availableForCollection: false,
    };
    expect(LivestockMenuSchema.safeParse(base).success).toBe(false);
    expect(LivestockMenuSchema.safeParse({
      ...base,
      availableForCollection: true,
    }).success).toBe(true);
    expect(LivestockMenuSchema.safeParse({
      ...base,
      availableForCollection: true,
      bundleType: "count",
      bundleValue: 1.5,
      bundleUnit: "pieces",
    }).success).toBe(false);
  });
});
