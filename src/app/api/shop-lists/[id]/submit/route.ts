import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireCustomer } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { normalizePhone } from "@/lib/phone";
import { assertPaymentProviderReady, getPayments } from "@/lib/payments";
import { dispatchShopListNotifications } from "@/lib/notify";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { publicAppUrl } from "@/lib/public-app-url";
import { MAX_DRIVER_TIP_RAND } from "@/lib/driver-tips";
import { onlyPayShapEnabled } from "@/lib/env";

const Input = z.object({
  paymentOption: z.enum(["wallet", "card", "pay_online", "payshap"]).default("wallet"),
  idempotencyKey: z.string().uuid(),
  tipAmount: z.number().int().min(0).max(MAX_DRIVER_TIP_RAND).default(0),
});

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireCustomer();
    if (user.is_anonymous) throw new HttpError(401, "Save your customer account before paying for a Shop List.");
    const { id } = await params;
    const input = Input.parse(await request.json());
    if (onlyPayShapEnabled() && input.paymentOption !== "payshap") {
      throw new HttpError(400, "Only PayShap is available for payment.", "payshap_only");
    }
    const admin = supabaseAdmin();
    const { data: list, error: listError } = await admin.from("shop_lists")
      .select("id,owner_id,name,status,payment_status,total_cents,tip_amount,delivery_lat,delivery_lng,delivery_address_text")
      .eq("id", id).eq("owner_id", user.id).maybeSingle();
    if (listError) throw listError;
    if (!list) throw new HttpError(404, "Shop List not found.");
    if (!list.delivery_address_text || list.delivery_lat === null || list.delivery_lng === null) {
      throw new HttpError(400, "Choose a delivery address before continuing.");
    }

    if (list.status === "draft") {
      const { error: submitError } = await admin.rpc("submit_shop_list", {
        p_list_id: id,
        p_idempotency_key: input.idempotencyKey,
        p_cash_payment: false,
      });
      if (submitError) {
        const messages: Record<string, string> = {
          shop_list_items_required: "Add at least one item before submitting.",
          shop_list_not_submittable: "This Shop List is no longer ready to submit.",
          shop_list_hold_not_configured: "A Shop List holding amount has not been configured yet.",
          shop_list_total_exceeds_payment_limit: "This Shop List total is too high to submit.",
        };
        throw new HttpError(409, messages[submitError.message] ?? "Could not submit your Shop List.");
      }
      return Response.json({ status: "submitted", listId: id });
    }

    if (list.status === "submitted") {
      return Response.json({ status: "submitted", listId: id });
    }
    if (list.status === "claimed" && list.payment_status === "paid") {
      return Response.json({ status: "paid", listId: id });
    }
    if (list.status !== "claimed" || !["unpaid", "failed"].includes(list.payment_status)) {
      throw new HttpError(409, "A shopper must accept this request before payment can begin.");
    }
    const { data: run, error: runError } = await admin.from("shop_runs")
      .select("status,driver_id,claim_expires_at").eq("list_id", id).maybeSingle();
    if (runError) throw runError;
    if (!run || run.status !== "claimed" || !run.driver_id
      || !run.claim_expires_at || Date.parse(run.claim_expires_at) <= Date.now()) {
      throw new HttpError(409, "This shopper's 15-minute payment window has expired. Wait for another shopper to accept the request.");
    }
    const { data: priorAttempt, error: priorError } = await admin.from("shop_list_payment_attempts")
      .select("payment_transaction_id,status,redirect_url").eq("idempotency_key", input.idempotencyKey).maybeSingle();
    if (priorError) throw priorError;
    if (priorAttempt) {
      if (priorAttempt.redirect_url) return Response.json({ status: priorAttempt.status, redirectUrl: priorAttempt.redirect_url });
      if (priorAttempt.status === "paid") return Response.json({ status: "paid", listId: id });
      throw new HttpError(409, "This payment is still processing. Refresh your Shop List shortly.");
    }

    const { data: pricedList, error: tipError } = await admin.rpc("set_shop_list_tip", {
      p_list_id: id,
      p_customer_id: user.id,
      p_tip_amount: input.tipAmount,
    });
    if (tipError) {
      const messages: Record<string, string> = {
        shop_list_not_payable: "This Shop List is no longer payable.",
        shop_list_total_exceeds_payment_limit: "This Shop List total is too high to pay.",
      };
      throw new HttpError(409, messages[tipError.message] ?? "Could not save the driver tip.");
    }
    if (!pricedList) throw new Error("The Shop List total could not be recalculated.");
    const submitted = { total_cents: pricedList.total_cents };

    if (onlyPayShapEnabled()) {
      const { data: setting, error: settingError } = await admin.from("payshap_settings")
        .select("recipient_name,shap_id").eq("id", true).maybeSingle();
      if (settingError) throw settingError;
      if (!setting?.recipient_name || !setting.shap_id) {
        throw new HttpError(409, "PayShap is not configured. Payment cannot begin.", "payshap_not_configured");
      }
      const reference = `PS-${randomUUID().replace(/-/g, "").slice(0, 8).toUpperCase()}`;
      const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
      const { error: updateError } = await admin.from("shop_lists").update({
        payment_option: "payshap",
        payment_status: "unpaid",
        payshap_recipient_name: setting.recipient_name,
        payshap_recipient_shap_id: setting.shap_id,
        payshap_reference: reference,
        payshap_expires_at: expiresAt,
      }).eq("id", id).eq("owner_id", user.id).eq("status", "claimed");
      if (updateError) throw updateError;
      return Response.json({
        status: "awaiting_payment_confirmation",
        listId: id,
        payshap: {
          recipientName: setting.recipient_name,
          shapId: setting.shap_id,
          amountCents: submitted.total_cents,
          reference,
          expiresAt,
        },
      });
    }

    if (input.paymentOption === "wallet") {
      const { data: existingWallet, error: walletReadError } = await admin.from("customer_wallets")
        .select("balance_cents").eq("customer_id", user.id).maybeSingle();
      if (walletReadError) throw walletReadError;
      if (!existingWallet) {
        const { error: walletCreateError } = await admin.from("customer_wallets")
          .upsert({ customer_id: user.id, balance_cents: 0 }, { onConflict: "customer_id", ignoreDuplicates: true });
        if (walletCreateError) throw walletCreateError;
      }
      const { data: wallet, error: walletError } = await admin.from("customer_wallets")
        .select("balance_cents").eq("customer_id", user.id).single();
      if (walletError) throw walletError;
      if (wallet.balance_cents < submitted.total_cents) {
        throw new HttpError(
          409,
          "Your wallet balance changed before payment. Add funds or choose another payment method.",
          "wallet_insufficient",
        );
      }
      const { data: payment, error: paymentError } = await admin.rpc("pay_shop_list_with_wallet", {
        p_list_id: id,
        p_customer_id: user.id,
        p_idempotency_key: input.idempotencyKey,
      });
      if (paymentError) {
        const messages: Record<string, string> = {
          wallet_not_found: "Your Fetcha wallet could not be found.",
          shop_list_not_payable: "This Shop List is no longer payable.",
          invalid_shop_list_total: "The Shop List total is invalid.",
        };
        throw new HttpError(409, messages[paymentError.message] ?? "Could not complete the wallet payment.");
      }
      if (payment?.status === "insufficient_balance") {
        throw new HttpError(409, "Your Fetcha wallet balance is too low. Add funds or choose another payment method.", "wallet_insufficient");
      }
      if (payment?.status === "paid") await dispatchShopListNotifications(id);
      return Response.json({
        status: payment?.status ?? "paid",
        listId: id,
        totalCents: submitted.total_cents,
        tipAmount: input.tipAmount,
      });
    }

    const email = user.email;
    if (!email) throw new HttpError(400, "Add an email address before paying online.");
    assertPaymentProviderReady();
    const provider = getPayments();
    const { data: profile, error: profileError } = await admin.from("profiles")
      .select("full_name,phone_e164").eq("id", user.id).single();
    if (profileError) throw profileError;
    const phone = normalizePhone(profile.phone_e164 ?? "");
    if (!phone) throw new HttpError(400, "Add a valid phone number to your account before paying.");
    const { error: optionError } = await admin.from("shop_lists")
      .update({ payment_option: input.paymentOption }).eq("id", id).eq("owner_id", user.id).eq("status", "claimed");
    if (optionError) throw optionError;

    const reference = randomUUID();
    const { data: transaction, error: transactionError } = await admin.from("payment_transactions").insert({
      reference,
      customer_id: user.id,
      shop_list_id: id,
      payment_type: "shop_list",
      amount_cents: submitted.total_cents,
      provider: "paystack",
      channel: input.paymentOption,
      status: "initialized",
    }).select("id").single();
    if (transactionError) throw transactionError;
    const { error: attemptError } = await admin.from("shop_list_payment_attempts").insert({
      list_id: id,
      idempotency_key: input.idempotencyKey,
      payment_transaction_id: transaction.id,
      amount_cents: submitted.total_cents,
      status: "processing",
    });
    if (attemptError) throw attemptError;

    const origin = new URL(request.url).origin;
    const appUrl = provider.name === "mock" && process.env.NODE_ENV !== "production"
      ? origin
      : publicAppUrl("/");
    try {
      const payment = await provider.createCheckout({
        groupId: id,
        reference,
        amountCents: submitted.total_cents,
        paymentMethod: input.paymentOption === "pay_online" ? "eft" : "card",
        paymentOption: input.paymentOption === "payshap" ? "pay_online" : input.paymentOption,
        customer: { name: profile.full_name ?? "Fetcha customer", phone, email },
        metadata: { transaction_id: transaction.id, transaction_type: "shop_list", customer_id: user.id },
        returnUrl: `${appUrl}/api/payments/return?reference=${reference}`,
        cancelUrl: `${appUrl}/shop-lists/${id}?payment=cancelled`,
        notifyUrl: `${appUrl}/api/webhooks/payments`,
      });
      const { error: updateError } = await admin.from("payment_transactions")
        .update({ provider_reference: payment.providerRef ?? reference, status: "pending" })
        .eq("id", transaction.id);
      if (updateError) throw updateError;
      const { error: attemptUpdateError } = await admin.from("shop_list_payment_attempts")
        .update({ redirect_url: payment.redirectUrl }).eq("payment_transaction_id", transaction.id);
      if (attemptUpdateError) throw attemptUpdateError;
      return Response.json({ status: "processing", redirectUrl: payment.redirectUrl });
    } catch (paymentError) {
      const { error: failedError } = await admin.from("payment_transactions")
        .update({ status: "failed" }).eq("id", transaction.id);
      if (failedError) throw failedError;
      throw paymentError;
    }
  } catch (error) {
    return toResponse(error);
  }
}
