import { getPayments, paymentAccountingProvider } from "@/lib/payments";
import { toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { dispatchOutbox, dispatchShopListNotifications, processNewVendorOrder } from "@/lib/notify";
import { encryptBankAccount } from "@/lib/crypto";
import { saveReusableCard } from "@/lib/payments/saved-cards";
import { refundLateVendorSubscriptionPayment } from "@/lib/payments/vendor-subscription-refunds";
import { markParcelOnlinePaymentFailed, markParcelOnlinePaymentPaid } from "@/lib/payments/parcel";
import { isSuccessfulCheckoutPayment } from "@/lib/checkout-order-policy";
import { activateVendorCategorySubscription, settleVendorCategoryRenewal } from "@/lib/vendor-category-billing";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  const raw = await request.text();
  try {
    const provider = getPayments();
    const event = await provider.parseWebhook(raw, request.headers);
    if (!event) return new Response("invalid payment webhook", { status: 400 });
    const admin = supabaseAdmin();
    const [{ data: group, error: groupError }, { data: campaign, error: campaignError }, { data: adCampaign, error: adCampaignError }, { data: visibilityBooking, error: visibilityBookingError }, { data: subscription, error: subscriptionError }, { data: merchantSubscription, error: merchantSubscriptionError }, { data: categorySubscription, error: categorySubscriptionError }, { data: transaction, error: transactionError }, { data: walletDeposit, error: walletDepositError }, { data: refund, error: refundError }] = await Promise.all([
      admin.from("checkout_groups").select("id,total_cents,payment_status").eq("id", event.reference).maybeSingle(),
      admin.from("vendor_campaigns").select("id,amount_cents,status,duration_hours").eq("payment_reference", event.reference).maybeSingle(),
      admin.from("ad_campaigns").select("id,price,status,payment_status").eq("paystack_reference", event.reference).maybeSingle(),
      admin.from("shop_visibility_bookings").select("id,price_cents,status,payment_status").eq("paystack_reference", event.reference).maybeSingle(),
      admin.from("vendor_subscriptions").select("id,vendor_id,interval,amount_cents,status,provider_mode").eq("payment_reference", event.reference).maybeSingle(),
      admin.from("merchant_subscriptions")
        .select("id,merchant_id,plan,amount,paystack_amount_cents,status,period_end")
        .eq("reference", event.reference).maybeSingle(),
      event.subscriptionCode
        ? admin.from("vendor_category_subscriptions")
          .select("id,vendor_id,category_id,reference,amount_cents,status,subscription_code")
          .eq("subscription_code", event.subscriptionCode).maybeSingle()
        : admin.from("vendor_category_subscriptions")
          .select("id,vendor_id,category_id,reference,amount_cents,status,subscription_code")
          .eq("reference", event.reference).maybeSingle(),
      admin.from("payment_transactions").select("id,customer_id,payment_type,shop_list_id,status,amount_cents,save_card,card_nickname,payment_method_id")
        .eq("reference", event.reference).maybeSingle(),
      admin.from("customer_wallet_transactions").select("customer_id,amount_cents,status,provider")
        .eq("reference", event.reference).eq("type", "deposit").maybeSingle(),
      event.providerRef ? admin.from("refunds").select("id,status").eq("provider_ref", event.providerRef).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
    ]);
    if (groupError) throw groupError;
    if (campaignError) throw campaignError;
    if (adCampaignError) throw adCampaignError;
    if (visibilityBookingError) throw visibilityBookingError;
    if (subscriptionError) throw subscriptionError;
    if (merchantSubscriptionError) throw merchantSubscriptionError;
    if (categorySubscriptionError) throw categorySubscriptionError;
    if (transactionError) throw transactionError;
    if (walletDepositError) throw walletDepositError;
    if (refundError) throw refundError;
    const { data: parcel, error: parcelError } = transaction?.payment_type === "parcel"
      ? await admin.from("parcel_deliveries").select("id,fare_cents,payment_status").eq("id", event.reference).eq("customer_id", transaction.customer_id).maybeSingle()
      : { data: null, error: null };
    if (parcelError) throw parcelError;
    const { data: shopList, error: shopListError } = transaction?.payment_type === "shop_list" && transaction.shop_list_id
      ? await admin.from("shop_lists").select("id,total_cents").eq("id", transaction.shop_list_id).eq("owner_id", transaction.customer_id).maybeSingle()
      : { data: null, error: null };
    if (shopListError) throw shopListError;
    const { error: insertError } = await admin.from("payment_events").insert({
      provider: provider.name,
      provider_event_id: event.eventId,
      group_id: group?.id ?? null,
      campaign_id: campaign?.id ?? null,
      reference_key: event.reference,
      payload: JSON.parse(raw),
    });
    if (insertError?.code === "23505") {
      const { data: priorEvent, error: priorError } = await admin.from("payment_events")
        .select("processed_at").eq("provider", provider.name).eq("provider_event_id", event.eventId).maybeSingle();
      if (priorError) throw priorError;
      if (priorEvent?.processed_at) return new Response("duplicate", { status: 200 });
    } else if (insertError) throw insertError;

    if (!group && !campaign && !adCampaign && !visibilityBooking && !subscription && !merchantSubscription && !categorySubscription && !transaction && !walletDeposit && !refund) return new Response("unknown payment reference", { status: 200 });
    if (transaction?.payment_type === "parcel" && !parcel) return new Response("unknown parcel payment reference", { status: 200 });
    if (transaction?.payment_type === "shop_list" && !shopList) return new Response("unknown Shop List payment reference", { status: 200 });
    if (refund) {
      const { error: refundUpdateError } = await admin.from("refunds")
        .update({
          status: event.status === "refunded" ? "processed" : "failed",
          updated_at: new Date().toISOString(),
        })
        .eq("id", refund.id);
      if (refundUpdateError) throw refundUpdateError;
    }
    const expectedAmount = group?.total_cents ?? campaign?.amount_cents ?? (adCampaign ? Math.round(adCampaign.price * 100) : undefined) ?? visibilityBooking?.price_cents ?? subscription?.amount_cents
      ?? merchantSubscription?.paystack_amount_cents ?? categorySubscription?.amount_cents ?? parcel?.fare_cents ?? shopList?.total_cents ?? walletDeposit?.amount_cents;
    if (!refund && (event.amountCents !== expectedAmount || (event.currency && event.currency !== "ZAR"))) {
      console.error("Paystack payment amount mismatch; manual review required.", {
        eventId: event.eventId, reference: event.reference, expected: expectedAmount,
        received: event.amountCents, currency: event.currency,
      });
      return new Response("amount mismatch; manual review required", { status: 200 });
    }

    if (transaction && event.status === "paid") {
      if (!["paid", "refunded"].includes(transaction.status)) {
        if (transaction.save_card) {
          await saveReusableCard({
            customerId: transaction.customer_id,
            transactionId: transaction.id,
            nickname: transaction.card_nickname ?? undefined,
            event,
            providerMode: process.env.PAYSTACK_MODE === "live" ? "live" : "test",
            markPaid: transaction.payment_type !== "verification",
          });
        }
        if (transaction.payment_type === "verification") {
          if (transaction.status === "pending") {
            const { data: claimed, error: claimError } = await admin.from("payment_transactions")
              .update({ status: "processing_refund" })
              .eq("id", transaction.id).eq("status", "pending").select("id").maybeSingle();
            if (claimError) throw claimError;
            if (!claimed) return new Response("verification refund already claimed", { status: 200 });
          }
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
          const { error: refundedError } = await admin.from("payment_transactions")
            .update({ status: "refunded", refund_requested_at: new Date().toISOString() })
            .eq("id", transaction.id);
          if (refundedError) throw refundedError;
        } else {
          const { error: transactionPaidError } = await admin.from("payment_transactions")
            .update({ status: "paid", provider_reference: event.providerRef ?? event.reference })
            .eq("id", transaction.id).in("status", ["initialized", "pending"]);
          if (transactionPaidError) throw transactionPaidError;
        }
      }
      if (walletDeposit && (event.status === "paid" || event.status === "failed")) {
        const { error: walletDepositError } = await admin.rpc("settle_customer_wallet_deposit", {
          p_reference: event.reference,
          p_provider_reference: event.providerRef ?? event.reference,
          p_paid: event.status === "paid",
        });
        if (walletDepositError) throw walletDepositError;
      }
    }
    if (transaction?.payment_type === "parcel" && parcel && event.status === "paid") {
      await markParcelOnlinePaymentPaid(parcel.id, paymentAccountingProvider(provider.name), event.providerRef ?? event.reference);
    } else if (transaction?.payment_type === "parcel" && parcel && event.status === "failed") {
      const { error: transactionFailedError } = await admin.from("payment_transactions")
        .update({ status: "failed", provider_reference: event.providerRef ?? event.reference })
        .eq("id", transaction.id).in("status", ["initialized", "pending"]);
      if (transactionFailedError) throw transactionFailedError;
      await markParcelOnlinePaymentFailed(parcel.id, paymentAccountingProvider(provider.name), event.providerRef ?? event.reference);
    } else if (transaction?.payment_type === "shop_list" && event.status === "failed" && !["failed", "paid"].includes(transaction.status)) {
      const { error: transactionFailedError } = await admin.from("payment_transactions")
        .update({ status: "failed", provider_reference: event.providerRef ?? event.reference })
        .eq("id", transaction.id).in("status", ["initialized", "pending"]);
      if (transactionFailedError) throw transactionFailedError;
    }
    if (transaction?.payment_type === "shop_list" && shopList && ["paid", "failed"].includes(event.status)) {
      await dispatchShopListNotifications(shopList.id);
    }

    if (group && isSuccessfulCheckoutPayment(event.status)) {
      const { data: result, error } = await admin.rpc("mark_checkout_group_paid", {
        p_group: group.id, p_provider: paymentAccountingProvider(provider.name), p_reference: event.providerRef ?? event.eventId,
      });
      if (error) throw error;
      if (result === "ok") {
        const { data: orders, error: ordersError } = await admin.from("orders").select("id").eq("group_id", group.id);
        if (ordersError) throw ordersError;
        for (const order of orders ?? []) await processNewVendorOrder(order.id);
        await dispatchOutbox(5, { channel: "whatsapp", vendorOrdersOnly: true });
      } else if (result === "discount_code_already_used") {
        const refundResult = await provider.refund({
          providerRef: event.providerRef ?? event.eventId,
          amountCents: group.total_cents,
          reason: "Discount code already used",
        });
        const { error: refundInsertError } = await admin.from("refunds").insert({
          group_id: group.id,
          amount_cents: group.total_cents,
          reason: "Discount code already used",
          status: "done",
          provider_ref: refundResult.refundRef,
        });
        if (refundInsertError) throw refundInsertError;
        const { error: groupRefundError } = await admin.from("checkout_groups")
          .update({ payment_status: "refunded", provider_reference: refundResult.refundRef }).eq("id", group.id);
        if (groupRefundError) throw groupRefundError;
        const { error: stockReleaseError } = await admin.rpc("release_checkout_attempt_stock", { p_group: group.id });
        if (stockReleaseError) throw stockReleaseError;
      } else if (result === "late") {
        await provider.refund({ providerRef: event.providerRef ?? event.eventId, amountCents: group.total_cents, reason: "Late payment after expiry" });
        const { error: refundError } = await admin.from("refunds").insert({
          group_id: group.id, amount_cents: group.total_cents, reason: "Late payment after expiry", status: "done",
          provider_ref: event.providerRef ?? event.eventId,
        });
        if (refundError) throw refundError;
        const { error: updateError } = await admin.from("checkout_groups").update({ payment_status: "refunded" }).eq("id", group.id);
        if (updateError) throw updateError;
      }
    } else if (campaign && event.status === "paid") {
      const start = new Date();
      const end = new Date(start.getTime() + campaign.duration_hours * 60 * 60_000);
      const { error } = await admin.from("vendor_campaigns").update({
        status: "active",
        paid_at: start.toISOString(),
        starts_at: start.toISOString(),
        ends_at: end.toISOString(),
        provider: provider.name,
      }).eq("id", campaign.id).eq("status", "pending_payment");
      if (error) throw error;
    } else if (adCampaign && event.status === "paid") {
      const { error } = await admin.rpc("activate_paid_ad_campaign", {
        p_campaign_id: adCampaign.id,
      });
      if (error) throw error;
    } else if (visibilityBooking && event.status === "paid" && visibilityBooking.payment_status !== "paid") {
      const { error } = await admin.from("shop_visibility_bookings").update({
        payment_status: "paid",
        status: "pending_review",
      }).eq("id", visibilityBooking.id).eq("payment_status", "unpaid").eq("status", "pending_payment");
      if (error) throw error;
    } else if (visibilityBooking && event.status === "failed" && visibilityBooking.status === "pending_payment") {
      const { error } = await admin.from("shop_visibility_bookings").update({
        status: "rejected",
        moderation_note: "Payment failed.",
      }).eq("id", visibilityBooking.id).eq("status", "pending_payment");
      if (error) throw error;
    } else if (subscription && event.status === "paid") {
      if (subscription.status !== "pending_payment") return new Response("subscription payment already processed", { status: 200 });
      if (!event.authorizationCode || !event.authorizationReusable || !event.customerCode || !provider.createPlan || !provider.createSubscription) {
        const { error } = await admin.from("vendor_subscriptions").update({ status: "activation_failed" }).eq("id", subscription.id);
        if (error) throw error;
        console.error("Paystack payment succeeded but no reusable authorization was returned for recurring billing.", { subscriptionId: subscription.id });
      } else {
        try {
          const plan = await provider.createPlan({
            name: `Fetcha ${subscription.interval} vendor plan`,
            amountCents: subscription.amount_cents,
            interval: subscription.interval,
          });
          const recurring = await provider.createSubscription({
            customerCode: event.customerCode,
            planCode: plan.planCode,
            authorizationCode: event.authorizationCode,
          });
          const { error } = await admin.from("vendor_subscriptions").update({
            status: "active",
            customer_code: event.customerCode,
            plan_code: plan.planCode,
            subscription_code: recurring.subscriptionCode,
            authorization_code_enc: encryptBankAccount(event.authorizationCode),
            starts_at: new Date().toISOString(),
          }).eq("id", subscription.id).eq("status", "pending_payment");
          if (error) throw error;
        } catch (reason) {
          const { error } = await admin.from("vendor_subscriptions").update({ status: "activation_failed" }).eq("id", subscription.id);
          if (error) throw error;
          console.error("Paystack took the first subscription payment, but recurring activation failed.", { subscriptionId: subscription.id, error: reason });
        }
      }
    } else if (merchantSubscription && (event.status === "paid" || event.status === "failed")) {
      const { data: settlement, error } = await admin.rpc("settle_vendor_subscription_payment", {
        p_reference: event.reference,
        p_paid: event.status === "paid",
        p_provider_reference: event.providerRef ?? event.reference,
      });
      if (error) throw error;
      const settlementStatus = typeof settlement === "object" && settlement !== null && "status" in settlement
        ? settlement.status
        : null;
      if (event.status === "paid" && (settlementStatus === "expired" || settlementStatus === "failed")) {
        await refundLateVendorSubscriptionPayment({
          subscriptionId: merchantSubscription.id,
          providerReference: event.providerRef ?? event.reference,
          amountCents: merchantSubscription.paystack_amount_cents,
        });
      }
    } else if (categorySubscription && event.subscriptionCode) {
      await settleVendorCategoryRenewal(admin, categorySubscription, event);
    } else if (categorySubscription && event.status === "paid") {
      await activateVendorCategorySubscription(admin, provider, event.reference, event);
    } else if (categorySubscription && event.status === "failed") {
      const { error: categoryPaymentError } = await admin.from("vendor_category_subscriptions")
        .update({ status: "cancelled", updated_at: new Date().toISOString() })
        .eq("id", categorySubscription.id).eq("status", "pending_payment");
      if (categoryPaymentError) throw categoryPaymentError;
    } else if (group && event.status === "failed") {
      const { error } = await admin.rpc("fail_group_payment", {
        p_group: group.id, p_provider: paymentAccountingProvider(provider.name), p_reference: event.providerRef ?? event.eventId,
      });
      if (error) throw error;
    } else if (campaign && event.status === "failed") {
      const { error } = await admin.from("vendor_campaigns").update({ status: "failed" })
        .eq("id", campaign.id).eq("status", "pending_payment");
      if (error) throw error;
    } else if (adCampaign && event.status === "failed") {
      const { error } = await admin.from("ad_campaigns").update({ status: "rejected", rejection_reason: "Payment failed." })
        .eq("id", adCampaign.id).eq("status", "pending_payment");
      if (error) throw error;
    } else if (subscription && event.status === "failed") {
      const { error } = await admin.from("vendor_subscriptions").update({ status: "cancelled" })
        .eq("id", subscription.id).eq("status", "pending_payment");
      if (error) throw error;
    }

    const { error: processedError } = await admin.from("payment_events").update({ processed_at: new Date().toISOString() })
      .eq("provider", provider.name).eq("provider_event_id", event.eventId);
    if (processedError) throw processedError;
    return new Response("ok", { status: 200 });
  } catch (error) { return toResponse(error); }
}
