import { describe, expect, it } from "vitest";
import { supportsProductFulfilment } from "@/lib/product-fulfilment";

const vendor = { accepts_delivery: true, accepts_collection: true };

describe("supportsProductFulfilment", () => {
  it("allows a method only when both the item and shop enable it", () => {
    expect(supportsProductFulfilment(
      { available_for_delivery: true, available_for_collection: false },
      vendor,
      "delivery",
    )).toBe(true);
    expect(supportsProductFulfilment(
      { available_for_delivery: true, available_for_collection: false },
      vendor,
      "collection",
    )).toBe(false);
  });

  it("never lets an item enable a shop-disabled method", () => {
    expect(supportsProductFulfilment(
      { available_for_delivery: true, available_for_collection: true },
      { accepts_delivery: false, accepts_collection: true },
      "delivery",
    )).toBe(false);
  });
});
