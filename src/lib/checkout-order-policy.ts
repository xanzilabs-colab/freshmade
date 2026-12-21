const deliveryPaymentOptions = new Set(["cash_delivery", "card_delivery"]);

export function shouldCreateOrderAtCheckout(paymentOption: string, fulfilment: string) {
  return fulfilment === "delivery" && deliveryPaymentOptions.has(paymentOption);
}

export function isSuccessfulCheckoutPayment(status: string) {
  return status === "paid";
}
