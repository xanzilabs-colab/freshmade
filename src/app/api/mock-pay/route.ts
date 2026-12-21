import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireCustomer } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { markParcelOnlinePaymentFailed, markParcelOnlinePaymentPaid } from "@/lib/payments/parcel";
import { signMockPayment } from "@/lib/payments/mock";
import { POST as paymentsWebhook } from "@/app/api/webhooks/payments/route";

const Input = z.union([
  z.object({ groupId: z.string().uuid(), outcome: z.enum(["paid", "failed"]).default("paid") }),
  z.object({ parcelId: z.string().uuid(), outcome: z.enum(["paid", "failed"]).default("paid") }),
  z.object({ walletReference: z.string().uuid(), outcome: z.enum(["paid", "failed"]).default("paid") }),
]);

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  if (process.env.NODE_ENV === "production" || (process.env.PAYMENT_PROVIDER ?? "mock") !== "mock") return Response.json({ error: "Mock payment is disabled." }, { status: 404 });
  try {
    const user = await requireCustomer();
    const input = Input.parse(await request.json());
    const admin = supabaseAdmin();
    if ("walletReference" in input) {
      const { walletReference, outcome } = input;
      const { data: transaction, error: transactionError } = await admin.from("customer_wallet_transactions")
        .select("id,status,amount_cents").eq("reference", walletReference).eq("customer_id", user.id)
        .eq("type", "deposit").maybeSingle();
      if (transactionError) throw transactionError;
      if (!transaction) throw new HttpError(404, "Wallet deposit was not found.");
      if (transaction.status === "completed" && outcome === "paid") return Response.json({ status: "completed" });
      if (transaction.status !== "pending") throw new HttpError(409, "This wallet deposit is no longer pending.");
      const { data, error } = await admin.rpc("settle_customer_wallet_deposit", {
        p_reference: walletReference,
        p_provider_reference: `mock-${walletReference}`,
        p_paid: outcome === "paid",
      });
      if (error) throw error;
      return Response.json({ status: (data as { status?: string } | null)?.status ?? outcome });
    }
    if ("parcelId" in input) {
      const { parcelId, outcome } = input;
      const { data: parcel, error: parcelError } = await admin.from("parcel_deliveries")
        .select("id,customer_id,fare_cents,payment_status").eq("id", parcelId).eq("customer_id", user.id).maybeSingle();
      if (parcelError) throw parcelError;
      if (!parcel) throw new HttpError(404, "Parcel payment was not found.");
      if (parcel.payment_status === "paid" && outcome === "paid") return Response.json({ status: "paid" });
      if (parcel.payment_status !== "pending") throw new HttpError(409, "This parcel payment is no longer pending.");
      const { data: transaction, error: transactionError } = await admin.from("payment_transactions")
        .select("id,amount_cents,status").eq("reference", parcelId).eq("customer_id", user.id).eq("payment_type", "parcel").maybeSingle();
      if (transactionError) throw transactionError;
      if (!transaction || transaction.amount_cents !== parcel.fare_cents) throw new HttpError(404, "Parcel payment was not found.");
      if (transaction.status !== "pending") throw new HttpError(409, "This parcel payment is no longer pending.");
      const providerReference = `mock-${parcelId}`;
      const { error: transactionUpdateError } = await admin.from("payment_transactions")
        .update({ status: outcome, provider_reference: providerReference }).eq("id", transaction.id).eq("status", "pending");
      if (transactionUpdateError) throw transactionUpdateError;
      if (outcome === "paid") await markParcelOnlinePaymentPaid(parcelId, "mock", providerReference);
      else await markParcelOnlinePaymentFailed(parcelId, "mock", providerReference);
      return Response.json({ status: outcome });
    }

    const { groupId, outcome } = input;
    const { data: group, error: groupError } = await admin.from("checkout_groups").select("id,customer_id,payment_status,total_cents").eq("id", groupId).single();
    if (groupError || group.customer_id !== user.id) throw new HttpError(404, "Payment was not found.");
    const raw = JSON.stringify({
      eventId: `mock-${randomUUID()}`,
      reference: groupId,
      status: outcome,
      amountCents: group.total_cents,
      providerRef: `mock-${groupId}`,
    });
    const webhookResponse = await paymentsWebhook(new Request(new URL("/api/webhooks/payments", request.url), {
      method: "POST",
      headers: { "x-mock-payment-signature": signMockPayment(raw) },
      body: raw,
    }));
    if (!webhookResponse.ok) throw new HttpError(webhookResponse.status, "Mock payment could not be processed.");
    const { data: updatedGroup, error: updatedGroupError } = await admin.from("checkout_groups")
      .select("payment_status").eq("id", groupId).single();
    if (updatedGroupError) throw updatedGroupError;
    if (updatedGroup.payment_status === "refunded") {
      throw new HttpError(409, "This checkout expired. The late payment was reversed.");
    }
    const { data: orders, error: ordersError } = await admin.from("orders").select("id").eq("group_id", groupId);
    if (ordersError) throw ordersError;
    const order = orders?.[0];
    return Response.json({ status: updatedGroup.payment_status, orderId: order?.id });
  } catch (error) {
    return toResponse(error);
  }
}
