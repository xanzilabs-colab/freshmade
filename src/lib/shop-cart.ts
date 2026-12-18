export type ShopCartLine = {
  department?: string;
  scheduleWhenClosed?: boolean;
};

export function isUnifiedShopCart(lines: readonly ShopCartLine[]) {
  return lines.length > 0 && lines.every((line) => line.department === "shop");
}

export function isScheduledShopCart(lines: readonly ShopCartLine[]) {
  return isUnifiedShopCart(lines) && lines.some((line) => line.scheduleWhenClosed);
}
