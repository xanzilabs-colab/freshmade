export const ORDER_REVIEW_TAGS = [
  "Fresh and hot",
  "Fast prep",
  "Generous portion",
  "Great packaging",
  "Friendly service",
] as const;

export type OrderReviewTag = (typeof ORDER_REVIEW_TAGS)[number];
