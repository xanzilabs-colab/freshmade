export const ORDER_REVIEW_TAGS = [
  "Tasty",
  "Fresh",
  "Good portion",
  "Well packed",
  "On time",
  "Friendly driver",
  "Cold food",
  "Late",
  "Small portion",
  "Wrong item",
  "Spilled",
  "Not fresh",
  "Fresh and hot",
  "Fast prep",
  "Generous portion",
  "Great packaging",
  "Friendly service",
] as const;

export type OrderReviewTag = (typeof ORDER_REVIEW_TAGS)[number];
export const ORDER_REVIEW_MAX_TAGS = 6;
