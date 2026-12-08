import { z } from "zod";
import { requireCustomer } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { getPayments, paymentAccountingProvider } from "@/lib/payments";
import { dispatchOutbox, notifyOrderEvent } from "@/lib/notify";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Reference = z.string().uuid();

export const runtime = "nodejs";
export const maxDuration = 60;

function ordersRedirect(request: Request, query: string) {
  return Response.redirect(new URL(`/orders?${query}`, request.url));
}

export async function GET(request: Request) {
  try {
    const user = await requireCustomer();
    const url = new URL(request.url);
    const reference = Reference.parse(url.searchParams.get("reference"));
    const admin = supabaseAdmin();
    const { data: group, error: groupError } = await admin.from("checkout_groups")
      .select("id,total_cents,payment_status").eq("id", reference).eq("customer_id", user.id).maybeSingle();
    if (groupError) throw groupError;
    if (!group) throw new HttpError(404, "This checkout could not be found.");
    if (group.payment_status === "paid") return ordersRedirect(request, `paid=${group.id}`);
    if (group.payment_status === "refunded") return ordersRedirect(request, "payment=refunded");

    const provider = getPayments();
    if (!provider.verifyTransaction) throw new HttpError(503, "This payment provider cannot verify checkout returns.");
    const event = await provider.verifyTransaction(reference);
    if (event.reference !== reference || event.amountCents !== group.total_cents || (event.currency && event.currency !== "ZAR")) {
      console.error("Payment return verification mismatch.", { reference, expected: group.total_cents, event });
      throw new HttpError(409, "We could not verify this payment. Your order status will update when the provider confirms it.");
    }

    if (event.status === "paid") {
      const { data: result, error } = await admin.rpc("mark_group_paid", {
        p_group: group.id,
        p_provider: paymentAccountingProvider(provider.name),
        p_reference: event.providerRef ?? event.eventId,
      });
      if (error) throw error;
      if (result === "ok") {
        const { data: orders, error: ordersError } = await admin.from("orders").select("id").eq("group_id", group.id);
        if (ordersError) throw ordersError;
        for (const order of orders ?? []) await notifyOrderEvent(order.id, "awaiting_vendor");
        await dispatchOutbox(5, { channel: "whatsapp", vendorOrdersOnly: true });
      } else if (result === "late") {
        const providerRef = event.providerRef ?? event.eventId;
        const refund = await provider.refund({
          providerRef,
          amountCents: group.total_cents,
          reason: "Late payment after expiry",
        });
        const { error: refundError } = await admin.from("refunds").insert({
          group_id: group.id,
          amount_cents: group.total_cents,
          reason: "Late payment after expiry",
          status: "done",
          provider_ref: refund.refundRef,
        });
        if (refundError) throw refundError;
        const { error: updateError } = await admin.from("checkout_groups")
          .update({ payment_status: "refunded" }).eq("id", group.id);
        if (updateError) throw updateError;
        return ordersRedirect(request, "payment=refunded");
      } else if (result !== "already_paid") {
        throw new HttpError(409, "This payment could not be applied to the order.");
      }
      return ordersRedirect(request, `paid=${group.id}`);
    }

    const { error: failError } = await admin.rpc("fail_group_payment", {
      p_group: group.id,
      p_provider: paymentAccountingProvider(provider.name),
      p_reference: event.providerRef ?? event.eventId,
    });
    if (failError) throw failError;
    return ordersRedirect(request, "payment=failed");
  } catch (error) {
    return toResponse(error);
  }
}
