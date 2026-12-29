import { describe, expect, it } from "vitest";
import { wholeRandTipCents } from "@/lib/driver-tips";

describe("driver tips", () => {
  it("converts whole Rand amounts to cents and rejects non-whole or negative amounts", () => {
    expect(wholeRandTipCents(10)).toBe(1_000);
    expect(wholeRandTipCents(0)).toBe(0);
    expect(() => wholeRandTipCents(1.5)).toThrow(RangeError);
    expect(() => wholeRandTipCents(-1)).toThrow(RangeError);
    expect(() => wholeRandTipCents(21_474_837)).toThrow(RangeError);
  });
});
