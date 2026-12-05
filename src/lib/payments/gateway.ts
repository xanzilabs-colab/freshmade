import "server-only";
import type { PaymentProvider } from "./types";

async function externalGatewayRequired(): Promise<never> {
  throw new Error("The payment gateway is not configured. Supply the selected gateway's API documentation before enabling live payments.");
}

export const gatewayProvider: PaymentProvider = {
  name: process.env.PAYMENT_PROVIDER ?? "gateway",
  createCheckout: externalGatewayRequired,
  parseWebhook: externalGatewayRequired,
  refund: externalGatewayRequired,
};
