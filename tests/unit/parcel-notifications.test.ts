import { describe, expect, it } from "vitest";
import { parcelNotificationContent, parcelStatusLabel, parcelTrackingMessage } from "@/lib/parcel-notifications";

const shared = {
  parcelId: "12345678-1234-1234-1234-123456789012",
  trackingUrl: "https://freshamade.co.za/parcels/track/abc123",
};

describe("parcelNotificationContent", () => {
  it("sends the pickup PIN only to the sender when the parcel is requested", () => {
    const sender = parcelNotificationContent({
      ...shared,
      event: "requested",
      party: "sender",
      name: "Sam",
      pickupPin: "123456",
      dropoffPin: "654321",
    });
    const recipient = parcelNotificationContent({
      ...shared,
      event: "requested",
      party: "recipient",
      name: "Alex",
      pickupPin: "123456",
      dropoffPin: "654321",
    });

    expect(sender.vars[3]).toContain("123456");
    expect(sender.vars[3]).not.toContain("654321");
    expect(recipient.vars[3]).not.toContain("123456");
    expect(recipient.vars[3]).not.toContain("654321");
    expect(recipient.vars[3]).toContain("after the driver picks up");
  });

  it("sends the delivery PIN to sender and recipient after pickup is confirmed", () => {
    const sender = parcelNotificationContent({
      ...shared,
      event: "picked_up",
      party: "sender",
      name: "Sam",
      dropoffPin: "654321",
    });
    const recipient = parcelNotificationContent({
      ...shared,
      event: "picked_up",
      party: "recipient",
      name: "Alex",
      dropoffPin: "654321",
    });

    expect(sender.vars[3]).toContain("654321");
    expect(recipient.vars[3]).toContain("654321");
    expect(recipient.vars[3]).not.toContain("123456");
    expect(recipient.vars[4]).toBe(shared.trackingUrl);
  });

  it("describes on-the-way and outside events separately for the recipient", () => {
    const onTheWay = parcelNotificationContent({ ...shared, event: "out_for_delivery", party: "recipient", name: "Alex", dropoffPin: "654321" });
    const outside = parcelNotificationContent({ ...shared, event: "driver_outside", party: "recipient", name: "Alex" });

    expect(onTheWay.vars[2]).toBe("on the way");
    expect(onTheWay.vars[3]).toContain("654321");
    expect(onTheWay.vars[3]).toContain("delivery PIN");
    expect(outside.vars[2]).toBe("outside");
    expect(outside.text).toContain("is outside.");
    expect(outside.vars[3]).toContain("outside");
  });

  it("says the parcel was delivered without saying it was marked delivered", () => {
    const delivered = parcelNotificationContent({ ...shared, event: "delivered", party: "sender", name: "Sam" });

    expect(delivered.text).toContain("The parcel has been delivered.");
    expect(delivered.text).not.toContain("marked as delivered");
  });
});

describe("parcelStatusLabel", () => {
  it("shows driver arrival without changing the delivery status", () => {
    expect(parcelStatusLabel("out_for_delivery")).toBe("On the way");
    expect(parcelStatusLabel("out_for_delivery", "2026-12-14T00:00:00Z")).toBe("Driver outside");
  });
});

describe("parcel tracking messages", () => {
  it("announces on-the-way and outside updates clearly", () => {
    expect(parcelTrackingMessage("out_for_delivery")).toContain("on the way");
    expect(parcelTrackingMessage("out_for_delivery", "2026-12-14T00:00:00Z")).toContain("outside");
  });
});
