export type CustomerOrderStatus = {
  status: string;
  fulfilment: string;
};

export function customerOrderSteps(fulfilment: string) {
  return fulfilment === "collection"
    ? ["Order placed", "Being prepared", "Ready for collection", "Collected"]
    : ["Order placed", "Being prepared", "Ready for driver pickup", "Driver picked up", "On the way", "Delivered"];
}

export function customerOrderStep(order: CustomerOrderStatus) {
  if (order.fulfilment === "collection") {
    if (order.status === "preparing") return 1;
    if (order.status === "ready") return 2;
    if (order.status === "collected") return 3;
    return 0;
  }

  if (order.status === "preparing") return 1;
  if (order.status === "ready") return 2;
  if (order.status === "picked_up") return 3;
  if (order.status === "out_for_delivery") return 4;
  if (order.status === "delivered") return 5;
  return 0;
}

export function customerOrderStatusLabel(order: CustomerOrderStatus) {
  if (order.status === "pending_payment") return "Payment required";
  if (order.status === "confirmed") return "Order confirmed";
  if (order.status === "scheduled") return "Scheduled for shop opening";
  if (order.status === "awaiting_vendor") return "Waiting for shop acceptance";
  if (order.status === "preparing") return "Being prepared";
  if (order.status === "ready") return order.fulfilment === "collection" ? "Ready for collection" : "Waiting for a driver to collect your order";
  if (order.status === "picked_up") return "Driver picked up your order";
  if (order.status === "out_for_delivery") return "Driver is on the way";
  if (order.status === "delivered") return "Delivered";
  if (order.status === "collected") return "Collected";
  if (order.status === "cancelled") return "Cancelled";
  if (order.status === "declined") return "Declined by the shop";
  if (order.status === "expired") return "Expired";
  if (order.status === "refunded") return "Refunded";
  if (order.status === "no_show") return "Not collected";
  return order.status.replaceAll("_", " ");
}
