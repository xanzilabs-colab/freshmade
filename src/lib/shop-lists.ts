export const SHOP_LIST_GROUPS = [
  "Fresh and bakery",
  "Cold drinks and juices",
  "Canned and dry goods",
  "Cooking and pantry",
  "Household and cleaning",
  "Toiletries and personal care",
  "Snacks and sweets",
  "Hubbly and smoking accessories",
  "Liquor (18+)",
  "Live poultry",
  "Other",
] as const;

export type ShopListGroup = (typeof SHOP_LIST_GROUPS)[number];
export type ShopListKind = "shopping" | "stokvel" | "errands";
export type ShopListItemStatus = "pending" | "found" | "not_found" | "substituted" | "skipped";
export type ShopListHomeTab = "active" | "drafts" | "completed";

export const SHOP_LIST_ACTIVE_STATUSES = [
  "submitted",
  "paid",
  "claimed",
  "shopping",
  "packed",
  "out_for_delivery",
  "delivered",
] as const;

export function normalizeShopListGroup(value: unknown): ShopListGroup {
  return typeof value === "string" && SHOP_LIST_GROUPS.includes(value as ShopListGroup)
    ? value as ShopListGroup
    : "Other";
}

export function calculateShopListHoldingCents(
  budgetCents: number | null,
  matchedSubtotalCents: number,
  fallbackCents: number,
) {
  if (!Number.isSafeInteger(matchedSubtotalCents) || matchedSubtotalCents < 0
    || !Number.isSafeInteger(fallbackCents) || fallbackCents < 0) {
    throw new Error("Shop List amounts must be non-negative whole cents.");
  }
  if (budgetCents === null) return fallbackCents;
  if (!Number.isSafeInteger(budgetCents) || budgetCents < 0) {
    throw new Error("The budget must be a non-negative whole number of cents.");
  }
  return Math.max(0, budgetCents - matchedSubtotalCents);
}

export function countActiveShopLists(statuses: readonly string[]) {
  return statuses.filter((status) => SHOP_LIST_ACTIVE_STATUSES.includes(status as (typeof SHOP_LIST_ACTIVE_STATUSES)[number])).length;
}

export function shopListHomeTab(status: string): ShopListHomeTab {
  if (status === "draft") return "drafts";
  if (["delivered", "closed", "cancelled"].includes(status)) return "completed";
  return "active";
}

export function parseShopListBudget(value: string) {
  const normalized = value.trim().replace(",", ".");
  if (!normalized) return null;
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) throw new Error("Enter a valid budget in rand.");
  const cents = Math.round(Number(normalized) * 100);
  if (!Number.isSafeInteger(cents)) throw new Error("The budget is too large.");
  return cents;
}
