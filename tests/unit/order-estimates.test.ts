import { describe, expect, it } from "vitest";
import {
  elapsedOrderMinutes,
  estimateOrderCompletion,
  fallbackDrivingMinutes,
  formatOrderDuration,
} from "@/lib/order-estimates";

describe("order completion estimates", () => {
  const now = Date.parse("2026-12-23T10:00:00.000Z");

  it("combines remaining preparation and route time into an arrival estimate", () => {
    const estimate = estimateOrderCompletion({
      now,
      readyEta: "2026-12-23T10:15:00.000Z",
      status: "preparing",
      fulfilment: "delivery",
      routeMinutes: 18,
    });

    expect(estimate).toEqual({
      estimatedAt: "2026-12-23T10:33:00.000Z",
      remainingMinutes: 33,
    });
  });

  it("uses a scheduled delivery time without requiring a route estimate", () => {
    expect(estimateOrderCompletion({
      now,
      scheduledDeliveryAt: "2026-12-23T11:00:00.000Z",
      status: "scheduled",
      fulfilment: "delivery",
    })).toMatchObject({
      estimatedAt: "2026-12-23T11:00:00.000Z",
      remainingMinutes: 60,
    });
  });

  it("estimates collection readiness from the shop's prep time", () => {
    expect(estimateOrderCompletion({
      now,
      status: "awaiting_vendor",
      fulfilment: "collection",
      defaultPrepMinutes: 20,
    })).toMatchObject({
      estimatedAt: "2026-12-23T10:20:00.000Z",
      remainingMinutes: 20,
    });
  });

  it("does not invent an arrival when delivery route timing is unavailable", () => {
    expect(estimateOrderCompletion({
      now,
      status: "ready",
      fulfilment: "delivery",
    })).toBeNull();
  });

  it("provides a distance-based fallback when a road route estimate is unavailable", () => {
    const routeMinutes = fallbackDrivingMinutes(5_000);
    expect(routeMinutes).toBe(13);
    expect(estimateOrderCompletion({
      now,
      createdAt: "2026-12-23T09:50:00.000Z",
      status: "ready",
      fulfilment: "delivery",
      routeMinutes,
    })).toMatchObject({
      estimatedAt: "2026-12-23T10:13:00.000Z",
      remainingMinutes: 13,
    });
  });

  it("reports the actual elapsed time after completion", () => {
    expect(elapsedOrderMinutes("2026-12-23T09:50:00.000Z", "2026-12-23T10:35:00.000Z")).toBe(45);
    expect(formatOrderDuration(75)).toBe("1 hr 15 min");
  });
});
