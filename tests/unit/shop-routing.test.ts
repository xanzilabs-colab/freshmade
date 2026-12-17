import { describe, expect, it } from "vitest";
import { chooseShopRouting } from "@/lib/shop-routing";

const settings = {
  stopPenaltyMinutes: 6,
  costPerKmMinutes: 2,
  maxStops: 3,
  maxDetourKm: 12,
  boostBonusCapPercent: 10,
};

describe("chooseShopRouting", () => {
  it("chooses a candidate set that covers the basket", () => {
    const result = chooseShopRouting([
      { id: "a", stock: { bread: 5 }, distanceKm: 2, boosted: false },
      { id: "b", stock: { milk: 5 }, distanceKm: 3, boosted: false },
    ], [
      { productId: "bread", quantity: 2 },
      { productId: "milk", quantity: 1 },
    ], settings);

    expect(result?.vendorIds.sort()).toEqual(["a", "b"]);
  });

  it("returns null when no candidate set covers the basket", () => {
    const result = chooseShopRouting([
      { id: "a", stock: { bread: 1 }, distanceKm: 2, boosted: false },
    ], [{ productId: "bread", quantity: 2 }], settings);

    expect(result).toBeNull();
  });

  it("rejects sets beyond the detour limit", () => {
    const result = chooseShopRouting([
      { id: "a", stock: { bread: 5 }, distanceKm: 7, boosted: false },
      { id: "b", stock: { milk: 5 }, distanceKm: 7, boosted: false },
    ], [
      { productId: "bread", quantity: 1 },
      { productId: "milk", quantity: 1 },
    ], settings);

    expect(result).toBeNull();
  });
});
