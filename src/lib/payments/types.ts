export type CheckoutInput = {
  groupId: string;
  reference: string;
  amountCents: number;
  paymentMethod: "card" | "eft";
  customer: { name: string; phone: string; email?: string };
  returnUrl: string;
  cancelUrl: string;
  notifyUrl: string;
};

export type PaymentEvent = {
  eventId: string;
  reference: string;
  status: "paid" | "failed" | "refunded";
  amountCents: number;
  providerRef?: string;
};

export interface PaymentProvider {
  name: string;
  createCheckout(input: CheckoutInput): Promise<{ redirectUrl: string; providerRef?: string }>;
  parseWebhook(raw: string, headers: Headers): Promise<PaymentEvent | null>;
  refund(input: { providerRef: string; amountCents: number; reason: string }): Promise<{ refundRef: string }>;
  payout?(input: { reference: string; amountCents: number; account: { holder: string; bank: string; number: string; branch?: string } }): Promise<{ providerRef: string }>;
}
