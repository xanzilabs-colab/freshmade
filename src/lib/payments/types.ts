export type CheckoutInput = {
  groupId: string;
  reference: string;
  amountCents: number;
  paymentMethod: "card" | "eft";
  paymentOption?: "apple_pay" | "google_pay" | "card" | "saved_card" | "pay_online";
  savedAuthorizationCode?: string;
  saveCard?: boolean;
  cardNickname?: string;
  customer: { name: string; phone?: string; email?: string };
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
  eventType?: string;
  subscriptionCode?: string;
  periodEnd?: string;
  providerRef?: string;
  currency?: string;
  metadata?: Record<string, unknown>;
  authorizationCode?: string;
  authorizationReusable?: boolean;
  customerCode?: string;
  authorization?: {
    brand?: string;
    last4?: string;
    expMonth?: string;
    expYear?: string;
    bank?: string;
    signature?: string;
  };
};

export interface PaymentProvider {
  name: string;
  createCheckout(input: CheckoutInput): Promise<{ redirectUrl: string; providerRef?: string }>;
  chargeAuthorization?(input: CheckoutInput): Promise<{ redirectUrl?: string; providerRef?: string }>;
  parseWebhook(raw: string, headers: Headers): Promise<PaymentEvent | null>;
  refund(input: { providerRef: string; amountCents: number; reason: string }): Promise<{ refundRef: string }>;
  deactivateAuthorization?(authorizationCode: string): Promise<void>;
  listBanks?(): Promise<{ name: string; code: string }[]>;
  createTransferRecipient?(input: { name: string; accountNumber: string; bankCode: string }): Promise<{ recipientCode: string }>;
  transfer?(input: { reference: string; amountCents: number; recipientCode: string; reason: string }): Promise<{ providerRef: string }>;
  verifyTransfer?(reference: string): Promise<{ status: string; reference: string; transferCode: string | null }>;
  createPlan?(input: { name: string; amountCents: number; interval: "daily" | "weekly" | "monthly" }): Promise<{ planCode: string }>;
  createSubscription?(input: { customerCode: string; planCode: string; authorizationCode: string }): Promise<{ subscriptionCode: string; emailToken?: string; nextPaymentDate?: string }>;
  cancelSubscription?(input: { subscriptionCode: string; emailToken: string }): Promise<void>;
  verifyTransaction?(reference: string): Promise<PaymentEvent>;
}
