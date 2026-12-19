export type ShopListTrackingInput = {
  listStatus: string;
  paymentStatus: string;
  runStatus?: string | null;
  claimExpiresAt?: string | null;
  now?: number;
};

export function shopListTracking(input: ShopListTrackingInput) {
  const paid = input.paymentStatus === "paid";
  const claimExpired = Boolean(input.claimExpiresAt && Date.parse(input.claimExpiresAt) <= (input.now ?? Date.now()));
  const status = input.runStatus === "open" && ["submitted", "paid", "claimed"].includes(input.listStatus)
    ? "submitted"
    : input.runStatus && input.runStatus !== "open"
      ? input.runStatus
      : input.listStatus;

  if (status === "draft") {
    return { status, label: "Draft", detail: "Your list is not submitted yet.", step: 0, claimExpired: false };
  }
  if (status === "submitted" || status === "paid") {
    return {
      status: "submitted",
      label: paid ? "Payment received · waiting for a shopper" : "Waiting for a shopper",
      detail: paid
        ? "Payment is confirmed. We’ll update you when a shopper accepts your request."
        : "Your request is submitted. Payment is only due after a shopper accepts.",
      step: 1,
      claimExpired: false,
    };
  }
  if (status === "claimed") {
    if (paid) return {
      status,
      label: "Payment confirmed · shopper can start",
      detail: "Your shopper accepted and payment is confirmed. Shopping can begin.",
      step: 3,
      claimExpired: false,
    };
    if (claimExpired) return {
      status: "claim_expired",
      label: "Payment window ended",
      detail: "This shopper’s payment window ended. Your request will reopen for another shopper.",
      step: 2,
      claimExpired: true,
    };
    return {
      status,
      label: "Shopper accepted · payment due",
      detail: "Pay within 15 minutes of acceptance. Shopping starts only after payment is confirmed.",
      step: 2,
      claimExpired: false,
    };
  }
  if (status === "shopping") return {
    status,
    label: paid ? "Shopping in progress" : "Payment status needs attention",
    detail: paid ? "Your shopper is picking the requested items." : "Shopping is marked in progress, but payment is not confirmed. Contact support.",
    step: 4,
    claimExpired: false,
  };
  if (status === "packed") return {
    status,
    label: "Packed · waiting for delivery",
    detail: "Your shopping is packed and waiting for the delivery handoff.",
    step: 5,
    claimExpired: false,
  };
  if (status === "out_for_delivery") return {
    status,
    label: "Out for delivery",
    detail: "Your shopper is on the way with your list.",
    step: 5,
    claimExpired: false,
  };
  if (status === "delivered" || status === "closed") return {
    status,
    label: "Delivered",
    detail: "Your Shop List has been delivered.",
    step: 6,
    claimExpired: false,
  };
  return {
    status,
    label: status.replaceAll("_", " "),
    detail: "Your Shop List status was updated.",
    step: 1,
    claimExpired: false,
  };
}
