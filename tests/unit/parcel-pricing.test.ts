import { describe, expect, it } from "vitest";
import { parcelQuote } from "@/lib/parcel-pricing";

describe("parcelQuote", () => {
  it("uses the prototype parcel prices and adds the R6 service fee", () => {
    expect(parcelQuote("small")).toEqual({ parcelPriceCents: 3000, serviceFeeCents: 600, totalCents: 3600 });
    expect(parcelQuote("medium")).toEqual({ parcelPriceCents: 4500, serviceFeeCents: 600, totalCents: 5100 });
    expect(parcelQuote("large")).toEqual({ parcelPriceCents: 7000, serviceFeeCents: 600, totalCents: 7600 });
  });
});
