import { z } from "zod";
import { requireCustomer } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { getPayments } from "@/lib/payments";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Reference = z.string().uuid();

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const user = await requireCustomer();
    const reference = Reference.parse(new URL(request.url).searchParams.get("reference"));
    const admin = supabaseAdmin();
    const { data: transaction, error: transactionError } = await admin.from("customer_wallet_transactions")
      .select("amount_cents,status,provider").eq("reference", reference)
      .eq("customer_id", user.id).eq("type", "deposit").maybeSingle();
    if (transactionError) throw transactionError;
    if (!transaction) throw new HttpError(404, "Wallet deposit not found.");
    if (transaction.status === "completed") return Response.redirect(new URL("/account/wallet?deposit=paid", request.url));
    if (transaction.status !== "pending") return Response.redirect(new URL("/account/wallet?deposit=failed", request.url));

    const provider = getPayments();
    if (transaction.provider !== provider.name || !provider.verifyTransaction) {
      throw new HttpError(503, "This wallet deposit cannot be verified with the configured payment provider.");
    }
    const event = await provider.verifyTransaction(reference);
    if (event.reference !== reference || event.amountCents !== transaction.amount_cents || (event.currency && event.currency !== "ZAR")) {
      console.error("Wallet deposit return verification mismatch.", { reference, expected: transaction.amount_cents, event });
      throw new HttpError(409, "We could not verify this deposit. Your balance will update when the provider confirms payment.");
    }
    const { data, error } = await admin.rpc("settle_customer_wallet_deposit", {
      p_reference: reference,
      p_provider_reference: event.providerRef ?? event.eventId,
      p_paid: event.status === "paid",
    });
    if (error) throw error;
    const status = (data as { status?: string } | null)?.status;
    return Response.redirect(new URL(`/account/wallet?deposit=${status === "completed" ? "paid" : "failed"}`, request.url));
  } catch (error) {
    return toResponse(error);
  }
}
