const TERMINAL_PAYMENT_STATUSES = new Set(["failed", "refunded", "partially_refunded"]);

export function shouldWaitForPaidOrder(paymentStatus: string, orderCreated: boolean) {
  return !orderCreated && !TERMINAL_PAYMENT_STATUSES.has(paymentStatus);
}
