import { describe, expect, it } from "vitest";
import { estimateShopSchedule, isMissingScheduledShopSchema, type ShopQueueOrder, type ShopVendorHours } from "@/lib/shop-scheduling";

const hours: ShopVendorHours[] = [
  { dow: 4, open_time: "09:00:00", close_time: "17:00:00" },
  { dow: 5, open_time: "09:00:00", close_time: "17:00:00" },
];

const order = (overrides: Partial<ShopQueueOrder>): ShopQueueOrder => ({
  status: "awaiting_vendor",
  prep_minutes: null,
  ready_eta: null,
  awaiting_since: null,
  created_at: "2026-12-17T14:00:00.000Z",
  scheduled_release_at: null,
  ...overrides,
});

describe("Shop scheduled delivery estimates", () => {
  it("recognizes only missing scheduled-order columns for migration fallback", () => {
    expect(isMissingScheduledShopSchema({
      code: "42703",
      message: "column orders.scheduled_release_at does not exist",
    })).toBe(true);
    expect(isMissingScheduledShopSchema({
      code: "42703",
      message: "column orders.scheduled_delivery_at does not exist",
    })).toBe(true);
    expect(isMissingScheduledShopSchema({
      code: "42703",
      message: "column orders.ready_eta does not exist",
    })).toBe(false);
    expect(isMissingScheduledShopSchema({
      code: "22P02",
      message: "invalid input value for enum order_status: scheduled",
    })).toBe(false);
  });

  it("uses the next Johannesburg opening and adds the 90-minute buffer", () => {
    const estimate = estimateShopSchedule(
      new Date("2026-12-17T15:06:00.000Z"),
      hours,
      [],
      20,
    );

    expect(estimate?.releaseAt.toISOString()).toBe("2026-12-18T07:00:00.000Z");
    expect(estimate?.deliveryAt.toISOString()).toBe("2026-12-18T08:30:00.000Z");
  });

  it("pushes the estimate back for active and previously scheduled orders", () => {
    const estimate = estimateShopSchedule(
      new Date("2026-12-17T15:06:00.000Z"),
      hours,
      [
        order({ status: "awaiting_vendor", prep_minutes: 20 }),
        order({ status: "scheduled", scheduled_release_at: "2026-12-18T07:00:00.000Z" }),
      ],
      20,
    );

    expect(estimate?.releaseAt.toISOString()).toBe("2026-12-18T08:50:00.000Z");
    expect(estimate?.deliveryAt.toISOString()).toBe("2026-12-18T10:20:00.000Z");
  });

  it("returns no estimate if the vendor has no valid opening hours", () => {
    expect(estimateShopSchedule(new Date(), [], [], 20)).toBeNull();
  });
});
