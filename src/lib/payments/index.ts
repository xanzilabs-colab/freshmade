import "server-only";
import { HttpError } from "@/lib/errors";
import { mockProvider } from "./mock";
import { gatewayProvider } from "./gateway";
import { paystackProvider } from "./paystack";

export function getPayments() {
  const provider = process.env.PAYMENT_PROVIDER ?? "mock";
  if (provider === "mock") return mockProvider;
  if (provider === "paystack") return paystackProvider;
  if (!process.env.PAYMENT_API_KEY || !process.env.PAYMENT_WEBHOOK_SECRET) throw new HttpError(503, "Online payments are not configured.");
  return gatewayProvider;
}

export function assertPaymentProviderReady(options: { demoOrder?: boolean } = {}) {
  const provider = process.env.PAYMENT_PROVIDER ?? "mock";
  if (provider === "mock" && process.env.NODE_ENV !== "production") return;
  if (provider === "mock") throw new HttpError(503, "Mock payments are disabled in production.");
  if (provider === "paystack") {
    if (options.demoOrder && process.env.PAYSTACK_MODE !== "test") {
      throw new HttpError(503, "Demo-shop orders require Paystack test mode. No live payment will be taken.");
    }
    if (process.env.PAYSTACK_MODE !== "test" && process.env.PAYSTACK_MODE !== "live" && process.env.NODE_ENV === "production") throw new HttpError(503, "Set PAYSTACK_MODE to live or test explicitly in production.");
    return;
  }
  throw new HttpError(503, "Live payments remain disabled until a gateway is selected and its official API documentation is implemented.");
}

export function paymentAccountingProvider(providerName: string) {
  return providerName === "paystack" && process.env.PAYSTACK_MODE === "test"
    ? "paystack_test"
    : providerName;
}

export function isPaystackTestMode() {
  return process.env.PAYMENT_PROVIDER === "paystack" && process.env.PAYSTACK_MODE === "test";
}
