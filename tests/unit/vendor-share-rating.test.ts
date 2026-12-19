import { describe, expect, it } from "vitest";
import { getRatingDisplay } from "@/lib/vendor-share-rating";

describe("getRatingDisplay", () => {
  it("shows only the new label when reviews are missing, unavailable, or zero", () => {
    expect(getRatingDisplay({ average: null, count: null })).toEqual({ tier: "new", average: null, countLabel: null });
    expect(getRatingDisplay({ average: 4.8, count: 0 })).toEqual({ tier: "new", average: null, countLabel: null });
    expect(getRatingDisplay({ average: "bad", count: 8 })).toEqual({ tier: "new", average: null, countLabel: null });
  });

  it("shows a rounded average but hides the count below the review threshold", () => {
    expect(getRatingDisplay({ average: 4.96, count: 3 })).toEqual({ tier: "few", average: "5.0", countLabel: null });
    expect(getRatingDisplay({ average: 4.5, count: 4 })).toEqual({ tier: "few", average: "4.5", countLabel: null });
    expect(getRatingDisplay({ average: 4.25, count: 1 })).toEqual({ tier: "few", average: "4.3", countLabel: null });
    expect(getRatingDisplay({ average: 4, count: 5 })).toEqual({ tier: "established", average: "4.0", countLabel: "5" });
  });

  it("formats established review counts with bounded, honest rounding", () => {
    expect(getRatingDisplay({ average: 6, count: 2_340 })).toEqual({ tier: "established", average: "5.0", countLabel: "2.3k+" });
    expect(getRatingDisplay({ average: -1, count: 2_000 })).toEqual({ tier: "established", average: "0.0", countLabel: "2k" });
    expect(getRatingDisplay({ average: 4.1, count: 12_345 })).toEqual({ tier: "established", average: "4.1", countLabel: "12k+" });
  });
});
