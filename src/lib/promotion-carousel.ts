export function promotionSlideIndex(index: number, slideCount: number, clone: boolean) {
  if (slideCount <= 1) return 0;
  return clone ? (index === 0 ? slideCount - 1 : 0) : index - 1;
}

export function promotionCarouselTargetPosition(position: number, slideCount: number, direction: -1 | 1) {
  if (slideCount <= 1) return 0;
  return Math.min(slideCount + 1, Math.max(0, position + direction));
}
