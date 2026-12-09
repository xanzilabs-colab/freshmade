export type CheckoutInput = {
  groupId: string;
  reference: string;
  amountCents: number;
  paymentMethod: "card" | "eft";
  customer: { name: string; phone: string; email?: string };
  metadata?: Record<string, string | number | boolean>;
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
  currency?: string;
  metadata?: Record<string, unknown>;
  authorizationCode?: string;
  authorizationReusable?: boolean;
  customerCode?: string;
};

export interface PaymentProvider {
  name: string;
  createCheckout(input: CheckoutInput): Promise<{ redirectUrl: string; providerRef?: string }>;
  parseWebhook(raw: string, headers: Headers): Promise<PaymentEvent | null>;
  refund(input: { providerRef: string; amountCents: number; reason: string }): Promise<{ refundRef: string }>;
  listBanks?(): Promise<{ name: string; code: string }[]>;
  createTransferRecipient?(input: { name: string; accountNumber: string; bankCode: string }): Promise<{ recipientCode: string }>;
  transfer?(input: { reference: string; amountCents: number; recipientCode: string; reason: string }): Promise<{ providerRef: string }>;
  verifyTransfer?(reference: string): Promise<{ status: string; reference: string; transferCode: string | null }>;
  createPlan?(input: { name: string; amountCents: number; interval: "daily" | "weekly" }): Promise<{ planCode: string }>;
  createSubscription?(input: { customerCode: string; planCode: string; authorizationCode: string }): Promise<{ subscriptionCode: string }>;
  verifyTransaction?(reference: string): Promise<PaymentEvent>;
}
