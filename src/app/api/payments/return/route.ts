import { z } from "zod";
import { requireCustomer } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { getPayments, paymentAccountingProvider } from "@/lib/payments";
import { dispatchOutbox, processNewVendorOrder } from "@/lib/notify";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { saveReusableCard } from "@/lib/payments/saved-cards";
import { markParcelOnlinePaymentFailed, markParcelOnlinePaymentPaid } from "@/lib/payments/parcel";

const Reference = z.string().uuid();

export const runtime = "nodejs";
export const maxDuration = 60;

function ordersRedirect(request: Request, query: string) {
  return Response.redirect(new URL(`/orders?${query}`, request.url));
}

function parcelRedirect(request: Request, parcelId: string, payment: "paid" | "failed" | "pending") {
  return Response.redirect(new URL(`/parcels/${parcelId}?payment=${payment}`, request.url));
}

export async function GET(request: Request) {
  try {
    const user = await requireCustomer();
    const url = new URL(request.url);
    const reference = Reference.parse(url.searchParams.get("reference"));
    const admin = supabaseAdmin();
    const [{ data: group, error: groupError }, { data: transaction, error: transactionError }] = await Promise.all([
      admin.from("checkout_groups")
        .select("id,total_cents,payment_status").eq("id", reference).eq("customer_id", user.id).maybeSingle(),
      admin.from("payment_transactions")
        .select("id,customer_id,payment_type,shop_list_id,status,amount_cents,save_card,card_nickname")
        .eq("reference", reference).eq("customer_id", user.id).maybeSingle(),
    ]);
    if (groupError) throw groupError;
    if (transactionError) throw transactionError;
    if (transaction?.payment_type === "shop_list" && transaction.shop_list_id) {
      const { data: list, error: listError } = await admin.from("shop_lists")
        .select("id,total_cents,status,payment_status").eq("id", transaction.shop_list_id).eq("owner_id", user.id).maybeSingle();
      if (listError) throw listError;
      if (!list) throw new HttpError(404, "This Shop List payment could not be found.");
      if (list.payment_status === "paid") {
        return Response.redirect(new URL(`/shop-lists/${list.id}?payment=paid`, request.url));
      }
      const provider = getPayments();
      if (!provider.verifyTransaction) throw new HttpError(503, "This payment provider cannot verify Shop List payments.");
      const event = await provider.verifyTransaction(reference);
      if (event.reference !== reference || event.amountCents !== list.total_cents || (event.currency && event.currency !== "ZAR")) {
        console.error("Shop List payment return verification mismatch.", { reference, expected: list.total_cents });
        throw new HttpError(409, "We could not verify this Shop List payment. Its status will update when the provider confirms it.");
      }
      const status = event.status === "paid" ? "paid" : "failed";
      const { error: transactionStatusError } = await admin.from("payment_transactions")
        .update({ status, provider_reference: event.providerRef ?? reference })
        .eq("id", transaction.id).in("status", ["initialized", "pending"]);
      if (transactionStatusError) throw transactionStatusError;
      return Response.redirect(new URL(`/shop-lists/${list.id}?payment=${status}`, request.url));
    }
    if (transaction?.payment_type === "verification") {
      if (transaction.status === "refunded") return Response.redirect(new URL("/account/payments?payment=card-added", request.url));
      const provider = getPayments();
      if (!provider.verifyTransaction) throw new HttpError(503, "This payment provider cannot verify card setup.");
      const event = await provider.verifyTransaction(reference);
      if (event.reference !== reference || event.status !== "paid" || event.amountCents !== transaction.amount_cents) {
        throw new HttpError(409, "We could not verify this card setup.");
      }
      if (transaction.save_card) {
        await saveReusableCard({
          customerId: transaction.customer_id,
          transactionId: transaction.id,
          nickname: transaction.card_nickname ?? undefined,
          event,
          providerMode: process.env.PAYSTACK_MODE === "live" ? "live" : "test",
          markPaid: false,
        });
      }
      if (transaction.status === "pending") {
        const { data: claimed, error: claimError } = await admin.from("payment_transactions")
          .update({ status: "processing_refund" })
          .eq("id", transaction.id).eq("status", "pending").select("id").maybeSingle();
        if (claimError) throw claimError;
        if (!claimed) {
          const { data: current, error: currentError } = await admin.from("payment_transactions")
            .select("status").eq("id", transaction.id).maybeSingle();
          if (currentError) throw currentError;
          if (current?.status === "refunded") return Response.redirect(new URL("/account/payments?payment=card-added", request.url));
          if (current?.status !== "processing_refund") throw new HttpError(409, "This card setup is still being processed.");
        }
      }
      const { data: existingRefund, error: refundReadError } = await admin.from("refunds")
        .select("id").eq("payment_transaction_id", transaction.id).maybeSingle();
      if (refundReadError) throw refundReadError;
      if (!existingRefund) {
        const refund = await provider.refund({
          providerRef: event.providerRef ?? event.reference,
          amountCents: transaction.amount_cents,
          reason: "Card verification charge",
        });
        const { error: refundError } = await admin.from("refunds").insert({
          payment_transaction_id: transaction.id,
          amount_cents: transaction.amount_cents,
          reason: "Card verification charge",
          status: "processing",
          provider_ref: refund.refundRef,
          initiated_by: transaction.customer_id,
          method: "paystack",
        });
        if (refundError) throw refundError;
      }
      const { error: transactionError } = await admin.from("payment_transactions")
        .update({ status: "refunded", provider_reference: event.providerRef ?? event.reference, refund_requested_at: new Date().toISOString() })
        .eq("id", transaction.id);
      if (transactionError) throw transactionError;
      return Response.redirect(new URL("/account/payments?payment=card-added", request.url));
    }
    if (transaction?.payment_type === "parcel") {
      const { data: parcel, error: parcelError } = await admin.from("parcel_deliveries")
        .select("id,fare_cents,payment_status,provider_reference").eq("id", reference).eq("customer_id", user.id).maybeSingle();
      if (parcelError) throw parcelError;
      if (!parcel) throw new HttpError(404, "This parcel payment could not be found.");
      if (parcel.payment_status === "paid") {
        await markParcelOnlinePaymentPaid(parcel.id, paymentAccountingProvider(getPayments().name), parcel.provider_reference ?? reference);
        return parcelRedirect(request, parcel.id, "paid");
      }
      if (transaction.status === "failed" || parcel.payment_status === "failed") return parcelRedirect(request, parcel.id, "failed");
      const provider = getPayments();
      if (!provider.verifyTransaction) throw new HttpError(503, "This payment provider cannot verify parcel returns.");
      const event = await provider.verifyTransaction(reference);
      if (event.reference !== reference || event.amountCents !== parcel.fare_cents || (event.currency && event.currency !== "ZAR")) {
        console.error("Parcel payment return verification mismatch.", { reference, expected: parcel.fare_cents, event });
        throw new HttpError(409, "We could not verify this parcel payment. Its status will update when the provider confirms it.");
      }
      if (event.status === "paid") {
        if (transaction.save_card) {
          await saveReusableCard({
            customerId: transaction.customer_id,
            transactionId: transaction.id,
            nickname: transaction.card_nickname ?? undefined,
            event,
            providerMode: process.env.PAYSTACK_MODE === "live" ? "live" : "test",
          });
        }
        const { error: transactionPaidError } = await admin.from("payment_transactions")
          .update({ status: "paid", provider_reference: event.providerRef ?? reference })
          .eq("id", transaction.id).eq("status", "pending");
        if (transactionPaidError) throw transactionPaidError;
        await markParcelOnlinePaymentPaid(parcel.id, paymentAccountingProvider(provider.name), event.providerRef ?? reference);
        return parcelRedirect(request, parcel.id, "paid");
      }
      const { error: transactionFailedError } = await admin.from("payment_transactions")
        .update({ status: "failed", provider_reference: event.providerRef ?? reference })
        .eq("id", transaction.id).eq("status", "pending");
      if (transactionFailedError) throw transactionFailedError;
      await markParcelOnlinePaymentFailed(parcel.id, paymentAccountingProvider(provider.name), event.providerRef ?? reference);
      return parcelRedirect(request, parcel.id, "failed");
    }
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
      const providerReference = event.providerRef ?? event.eventId;
      const { data: result, error: paymentError } = await admin.rpc("mark_checkout_group_paid", {
        p_group: group.id,
        p_provider: paymentAccountingProvider(provider.name),
        p_reference: providerReference,
      });
      if (paymentError) throw paymentError;
      if (result === "ok") {
        const { data: orders, error: ordersError } = await admin.from("orders").select("id").eq("group_id", group.id);
        if (ordersError) throw ordersError;
        if (!orders?.length) throw new HttpError(500, "Your payment was verified, but the order could not be confirmed. Contact support and do not pay again.");
        for (const order of orders) await processNewVendorOrder(order.id);
        await dispatchOutbox(5, { channel: "whatsapp", vendorOrdersOnly: true });
      } else if (result === "discount_code_already_used") {
        const refund = await provider.refund({
          providerRef: providerReference,
          amountCents: group.total_cents,
          reason: "Discount code already used",
        });
        const { error: refundError } = await admin.from("refunds").insert({
          group_id: group.id,
          amount_cents: group.total_cents,
          reason: "Discount code already used",
          status: "done",
          provider_ref: refund.refundRef,
        });
        if (refundError) throw refundError;
        const { error: groupError } = await admin.from("checkout_groups")
          .update({ payment_status: "refunded", provider_reference: refund.refundRef }).eq("id", group.id);
        if (groupError) throw groupError;
        const { error: stockError } = await admin.rpc("release_checkout_attempt_stock", { p_group: group.id });
        if (stockError) throw stockError;
        return ordersRedirect(request, "payment=refunded");
      } else if (result === "late") {
        const refund = await provider.refund({
          providerRef: providerReference,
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
        const { error: groupError } = await admin.from("checkout_groups")
          .update({ payment_status: "refunded" }).eq("id", group.id);
        if (groupError) throw groupError;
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
