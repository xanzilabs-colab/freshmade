import "server-only";
import { HttpError } from "@/lib/errors";
import { mockProvider } from "./mock";
import { gatewayProvider } from "./gateway";

export function getPayments() {
  const provider = process.env.PAYMENT_PROVIDER ?? "mock";
  if (provider === "mock") return mockProvider;
  if (!process.env.PAYMENT_API_KEY || !process.env.PAYMENT_WEBHOOK_SECRET) {
    throw new HttpError(503, "Online payments are not configured.");
  }
  return gatewayProvider;
}

export function assertPaymentProviderReady() {
  const provider = process.env.PAYMENT_PROVIDER ?? "mock";
  if (provider === "mock" && process.env.NODE_ENV !== "production") return;
  if (provider === "mock") throw new HttpError(503, "Mock payments are disabled in production.");
  throw new HttpError(503, "Live payments remain disabled until a gateway is selected and its official API documentation is implemented.");
}
