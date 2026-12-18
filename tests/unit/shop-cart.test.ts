import { describe, expect, it } from "vitest";
import { isScheduledShopCart, isUnifiedShopCart } from "@/lib/shop-cart";

describe("Shop cart classification", () => {
  it("recognizes unified Shop carts and schedules them when any item is outside delivery hours", () => {
    const lines = [
      { department: "shop", scheduleWhenClosed: false },
      { department: "shop", scheduleWhenClosed: true },
    ];

    expect(isUnifiedShopCart(lines)).toBe(true);
    expect(isScheduledShopCart(lines)).toBe(true);
  });

  it("does not schedule mixed food and Shop carts", () => {
    const lines = [
      { department: "shop", scheduleWhenClosed: true },
      { department: "food", scheduleWhenClosed: false },
    ];

    expect(isUnifiedShopCart(lines)).toBe(false);
    expect(isScheduledShopCart(lines)).toBe(false);
  });

  it("does not schedule open-only or empty carts", () => {
    expect(isScheduledShopCart([{ department: "shop", scheduleWhenClosed: false }])).toBe(false);
    expect(isUnifiedShopCart([])).toBe(false);
    expect(isScheduledShopCart([])).toBe(false);
  });
});
