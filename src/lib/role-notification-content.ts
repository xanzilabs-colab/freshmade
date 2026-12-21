export type AppNotificationContent = { title: string; body: string; url: string };

export function orderNotificationContent(input: {
  role: "vendor" | "driver";
  event: string;
  orderNumber: number | string;
  vendorName?: string;
  autoAccepted?: boolean;
}): AppNotificationContent | null {
  const { role, event, orderNumber, vendorName = "Your shop" } = input;
  if (role === "vendor") {
    if (event === "awaiting_vendor") {
      return input.autoAccepted
        ? { title: "Order auto-accepted", body: `Order #${orderNumber} is ready to prepare.`, url: "/vendor/orders" }
        : { title: "New order", body: `Order #${orderNumber} needs your response.`, url: "/vendor/orders" };
    }
    if (event === "vendor_reminder") {
      return { title: "Order needs your response", body: `Order #${orderNumber} is waiting.`, url: "/vendor/orders" };
    }
    if (event === "driver_claimed") {
      return { title: "Driver claimed delivery", body: `A driver has claimed order #${orderNumber}.`, url: "/vendor/orders" };
    }
    return null;
  }

  if (event === "delivery_available") {
    return { title: "Delivery available", body: `Order #${orderNumber} from ${vendorName} is ready for a driver.`, url: "/driver" };
  }
  if (event === "driver_claimed") {
    return { title: "Delivery assigned", body: `You claimed order #${orderNumber}.`, url: "/driver/active" };
  }
  return null;
}

export function payoutNotificationContent(input: {
  role: "vendor" | "driver";
  status: string;
  amount: number;
}): AppNotificationContent | null {
  const amount = `R${input.amount.toFixed(2)}`;
  const url = input.role === "vendor" ? "/vendor/wallet" : "/driver/earnings";
  if (input.status === "approved") {
    return { title: "Payout approved", body: `Your ${amount} payout request has been approved.`, url };
  }
  if (input.status === "completed") {
    return { title: "Payout sent", body: `Your ${amount} payout has been marked as completed.`, url };
  }
  if (input.status === "pending") {
    return { title: "Payout request updated", body: `Your ${amount} payout request is pending review.`, url };
  }
  return null;
}

export function supportNotificationContent(kind: "reply" | "resolved", ticketNumber: number, role: "vendor" | "driver", ticketId: string): AppNotificationContent {
  return {
    title: kind === "resolved" ? `Request T-${ticketNumber} resolved` : `Reply on request T-${ticketNumber}`,
    body: kind === "resolved" ? "Fetcha has resolved your support request." : "Fetcha replied to your support request.",
    url: `/${role}/help/${ticketId}`,
  };
}
