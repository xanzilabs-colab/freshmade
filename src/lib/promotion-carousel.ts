export function promotionSlideIndex(index: number, slideCount: number, clone: boolean) {
  if (slideCount <= 1) return 0;
  return clone ? (index === 0 ? slideCount - 1 : 0) : index - 1;
}
