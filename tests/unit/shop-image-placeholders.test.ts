import { describe, expect, it } from "vitest";
import { SHOP_COVER_PLACEHOLDERS, shopCoverPlaceholder } from "@/lib/shop-image-placeholders";

describe("shop image placeholders", () => {
  it("chooses a stable cover variant and uses both covers across shops", () => {
    const seeds = Array.from({ length: 20 }, (_, index) => `shop-${index}`);
    const variants = [...new Set(seeds.map(shopCoverPlaceholder))].sort();

    expect(shopCoverPlaceholder("stable-shop")).toBe(shopCoverPlaceholder("stable-shop"));
    expect(variants).toEqual([...SHOP_COVER_PLACEHOLDERS].sort());
  });
});
