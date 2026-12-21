export type ParcelNotificationEvent =
  | "requested"
  | "assigned"
  | "cash_collected"
  | "card_collected"
  | "picked_up"
  | "out_for_delivery"
  | "driver_outside"
  | "delivered";

type ParcelNotificationParty = "sender" | "recipient";

const eventLabels: Record<ParcelNotificationEvent, string> = {
  requested: "finding a driver",
  assigned: "driver assigned",
  cash_collected: "cash fare paid",
  card_collected: "card fare paid",
  picked_up: "picked up",
  out_for_delivery: "on the way",
  driver_outside: "outside",
  delivered: "delivered",
};

export function parcelStatusLabel(status: string, driverArrivedAt?: string | null) {
  if (status === "out_for_delivery" && driverArrivedAt) return "Driver outside";
  const labels: Record<string, string> = {
    requested: "Finding a driver",
    assigned: "Driver assigned",
    picked_up: "Picked up",
    out_for_delivery: "On the way",
    delivered: "Delivered",
    cancelled: "Cancelled",
  };
  return labels[status] ?? status.replaceAll("_", " ");
}

export function parcelTrackingMessage(status: string, driverArrivedAt?: string | null) {
  if (status === "requested") return "Looking for a driver near the pick-up address.";
  if (status === "assigned") return "Your rider is heading to the pick-up address.";
  if (status === "picked_up") return "Your rider picked up the parcel. They’ll mark when they’re on the way to the drop-off.";
  if (status === "out_for_delivery" && driverArrivedAt) return "Your rider is outside the drop-off address.";
  if (status === "out_for_delivery") return "Your rider is on the way to the drop-off.";
  if (status === "delivered") return "Delivered. Thanks for using Fetcha.";
  return "This parcel request was cancelled.";
}

export function parcelNotificationContent({
  event,
  party,
  name,
  parcelId,
  serviceNumber,
  trackingUrl,
  pickupPin,
  dropoffPin,
  payer,
}: {
  event: ParcelNotificationEvent;
  party: ParcelNotificationParty;
  name: string;
  parcelId: string;
  serviceNumber?: string | null;
  trackingUrl: string;
  pickupPin?: string;
  dropoffPin?: string;
  payer?: "sender" | "recipient";
}) {
  const reference = serviceNumber ?? `#${parcelId.slice(0, 8).toUpperCase()}`;
  let detail: string;

  if (event === "requested") {
    detail = party === "sender"
      ? `Keep the pickup PIN ${pickupPin ?? "shown in your tracking page"} for handover. The delivery PIN will be sent after the driver picks up the parcel.`
      : "The sender will share your delivery PIN after the driver picks up the parcel.";
  } else if (event === "assigned") {
    detail = "A driver has accepted this delivery.";
  } else if (event === "cash_collected") {
    detail = `The driver recorded the cash fare from the ${payer ?? "customer"}.`;
  } else if (event === "card_collected") {
    detail = `The driver recorded the card fare from the ${payer ?? "customer"}.`;
  } else if (event === "picked_up") {
    detail = party === "recipient"
      ? `The driver picked up your parcel. Your delivery PIN is ${dropoffPin ?? "available in the tracking page"}; share it only when the parcel is in front of you.`
      : `The driver picked up the parcel. Delivery PIN: ${dropoffPin ?? "available in the tracking page"}. Share it with the recipient.`;
  } else if (event === "out_for_delivery") {
    detail = party === "recipient"
      ? `The driver is on the way. Your delivery PIN is ${dropoffPin ?? "in the earlier message"}; share it only when the parcel is in front of you.`
      : `The driver is on the way to the recipient. Delivery PIN: ${dropoffPin ?? "in the earlier message"}.`;
  } else if (event === "driver_outside") {
    detail = party === "recipient"
      ? `The driver is outside. Your delivery PIN is ${dropoffPin ?? "in the earlier message"}; share it only after you have the parcel.`
      : `The driver has arrived outside the delivery address. Delivery PIN: ${dropoffPin ?? "in the earlier message"}.`;
  } else if (event === "delivered") {
    detail = "The parcel has been delivered.";
  } else {
    detail = "The parcel has been updated.";
  }

  const status = eventLabels[event];
  const text = `Hi ${name}, Fetcha parcel ${reference} is ${status}. ${detail} Track progress: ${trackingUrl}`;
  return {
    text,
    template: event === "out_for_delivery" || event === "driver_outside"
      ? undefined
      : "customer_parcel_update",
    vars: [name, reference, status, detail, trackingUrl],
  };
}
