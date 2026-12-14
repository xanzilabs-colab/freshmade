import { describe, expect, it } from "vitest";
import {
  orderNotificationContent,
  payoutNotificationContent,
  supportNotificationContent,
} from "@/lib/role-notification-content";

describe("role order notification content", () => {
  it("creates vendor notifications for new and waiting orders", () => {
    expect(orderNotificationContent({ role: "vendor", event: "awaiting_vendor", orderNumber: 52 })).toEqual({
      title: "New order",
      body: "Order #52 needs your response.",
      url: "/vendor/orders",
    });
    expect(orderNotificationContent({ role: "vendor", event: "vendor_reminder", orderNumber: 52 })?.title)
      .toBe("Order needs your response");
  });

  it("creates delivery notices for drivers and ignores unrelated events", () => {
    expect(orderNotificationContent({
      role: "driver",
      event: "delivery_available",
      orderNumber: 52,
      vendorName: "Sunny Kitchen",
    })).toEqual({
      title: "Delivery available",
      body: "Order #52 from Sunny Kitchen is ready for a driver.",
      url: "/driver",
    });
    expect(orderNotificationContent({ role: "driver", event: "ready", orderNumber: 52 })).toBeNull();
  });

  it("creates role-specific payout and support notifications", () => {
    expect(payoutNotificationContent({ role: "vendor", status: "completed", amount: 125.5 })).toEqual({
      title: "Payout sent",
      body: "Your R125.50 payout has been marked as completed.",
      url: "/vendor/wallet",
    });
    expect(supportNotificationContent("reply", 14, "driver", "ticket-id")).toEqual({
      title: "Reply on request T-14",
      body: "Fetcha replied to your support request.",
      url: "/driver/help/ticket-id",
    });
  });
});
