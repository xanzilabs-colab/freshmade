import { describe, expect, it } from "vitest";
import { isSingleVendorEatsOrderAllowed } from "@/lib/order-vendor-rules";

describe("isSingleVendorEatsOrderAllowed", () => {
  it("allows products from one Eats vendor", () => {
    expect(isSingleVendorEatsOrderAllowed([{ department: "food" }])).toBe(true);
  });

  it("rejects orders with more than one Eats vendor", () => {
    expect(isSingleVendorEatsOrderAllowed([{ department: "food" }, { department: "food" }])).toBe(false);
  });

  it("keeps multi-vendor Shop orders supported", () => {
    expect(isSingleVendorEatsOrderAllowed([{ department: "shop" }, { department: "shop" }])).toBe(true);
  });
});
