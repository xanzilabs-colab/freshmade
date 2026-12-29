import { z } from "zod";
import { requireCustomer } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { createCustomerWalletDeposit } from "@/lib/customer-wallet-deposits";
import { publicAppUrl } from "@/lib/public-app-url";

const Input = z.object({
  amountCents: z.number().int().min(1000).max(5_000_000),
  email: z.string().trim().email().max(254).optional(),
});

export async function POST(request: Request) {
  try {
    const user = await requireCustomer();
    if (user.is_anonymous) throw new HttpError(401, "Save your Fetcha account before adding wallet funds.");
    const input = Input.parse(await request.json());
    const email = input.email ?? user.email ?? undefined;
    const origin = new URL(request.url).origin;
    const appUrl = (process.env.PAYMENT_PROVIDER ?? "mock") === "mock" && process.env.NODE_ENV !== "production"
      ? origin
      : publicAppUrl("/");
    const deposit = await createCustomerWalletDeposit({
      customerId: user.id,
      amountCents: input.amountCents,
      email,
      appUrl,
    });
    return Response.json(deposit);
  } catch (error) {
    return toResponse(error);
  }
}
