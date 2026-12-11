import { describe, expect, it } from "vitest";
import { minimumLegFeeCents } from "../src/lib/fees";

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
