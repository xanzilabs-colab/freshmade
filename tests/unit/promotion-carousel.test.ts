import { describe, expect, it } from "vitest";
import { promotionCarouselTargetPosition, promotionSlideIndex } from "@/lib/promotion-carousel";

describe("promotion carousel slide indexing", () => {
  it("keeps a single banner on the active slide", () => {
    expect(promotionSlideIndex(0, 1, false)).toBe(0);
  });

  it("maps cloned end slides to their real slide indexes", () => {
    expect(promotionSlideIndex(0, 3, true)).toBe(2);
    expect(promotionSlideIndex(1, 3, false)).toBe(0);
    expect(promotionSlideIndex(4, 3, true)).toBe(0);
  });

  it("moves toward either edge clone to wrap in both directions", () => {
    expect(promotionCarouselTargetPosition(1, 3, -1)).toBe(0);
    expect(promotionCarouselTargetPosition(3, 3, 1)).toBe(4);
    expect(promotionCarouselTargetPosition(2, 3, -1)).toBe(1);
    expect(promotionCarouselTargetPosition(2, 3, 1)).toBe(3);
  });

  it("clamps rapid moves while an edge clone is transitioning", () => {
    expect(promotionCarouselTargetPosition(0, 3, -1)).toBe(0);
    expect(promotionCarouselTargetPosition(4, 3, 1)).toBe(4);
    expect(promotionCarouselTargetPosition(0, 1, 1)).toBe(0);
  });
});
