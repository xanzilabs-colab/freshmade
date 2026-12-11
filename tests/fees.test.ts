import { describe, expect, it } from "vitest";
import { deliveryFeeCents, minimumLegFeeCents, serviceFeeCents } from "../src/lib/fees";

describe("pricing fees", () => {
  it("calculates the 8% service fee with a R15 cap", () => {
    expect(serviceFeeCents(10_000)).toBe(800);
    expect(serviceFeeCents(25_000)).toBe(1_500);
  });

  it("uses the exact Lebowakgomo delivery tiers", () => {
    expect(deliveryFeeCents(3_000)).toBe(1_200);
    expect(deliveryFeeCents(4_500)).toBe(1_575);
    expect(deliveryFeeCents(6_000)).toBe(1_950);
    expect(deliveryFeeCents(8_000)).toBe(2_600);
    expect(deliveryFeeCents(10_000)).toBe(3_200);
    expect(deliveryFeeCents(10_001)).toBeNull();
  });
});

describe("minimumLegFeeCents", () => {
  it("uses the lowest configured fee, including variable-distance bands", () => {
    expect(minimumLegFeeCents([
      { max_m: 2_000, fee_cents: 1_500 },
      { min_m: 2_000, max_m: 4_000, min_fee_cents: 1_800, max_fee_cents: 2_400 },
    ])).toBe(1_500);
  });

  it("returns null when no delivery fee is configured", () => {
    expect(minimumLegFeeCents([])).toBeNull();
  });
});
