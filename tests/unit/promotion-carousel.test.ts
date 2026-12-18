import { describe, expect, it } from "vitest";
import { promotionSlideIndex } from "@/lib/promotion-carousel";

describe("promotion carousel slide indexing", () => {
  it("keeps a single banner on the active slide", () => {
    expect(promotionSlideIndex(0, 1, false)).toBe(0);
  });

  it("maps cloned end slides to their real slide indexes", () => {
    expect(promotionSlideIndex(0, 3, true)).toBe(2);
    expect(promotionSlideIndex(1, 3, false)).toBe(0);
    expect(promotionSlideIndex(4, 3, true)).toBe(0);
  });
});
