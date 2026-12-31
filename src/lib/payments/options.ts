export type PaymentOption =
  | "apple_pay"
  | "google_pay"
  | "card"
  | "saved_card"
  | "pay_online"
  | "wallet"
  | "cash_delivery"
  | "payshap";

export function paymentOptionRoute(option: PaymentOption) {
  const manual = option === "cash_delivery";
  const payShap = option === "payshap";
  return {
    manual,
    online: !manual && option !== "wallet" && !payShap,
    wallet: option === "wallet",
    payShap,
    paymentMethod: option === "payshap"
      ? "eft" as const
      : option === "pay_online"
      ? "eft" as const
      : option === "cash_delivery"
        ? "cash" as const
        : "card" as const,
  };
}

export function paymentOptionMatchesFulfilment(option: PaymentOption, fulfilment: "delivery" | "collection") {
  if (!paymentOptionRoute(option).manual) return true;
  return option.endsWith("delivery") === (fulfilment === "delivery");
}
