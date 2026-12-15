import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireCustomer } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { normalizePhone } from "@/lib/phone";
import { assertPaymentProviderReady, getPayments } from "@/lib/payments";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Input = z.object({
  paymentOption: z.enum(["wallet", "card", "pay_online", "cash_delivery"]),
  idempotencyKey: z.string().uuid(),
});

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireCustomer();
    if (user.is_anonymous) throw new HttpError(401, "Save your customer account before paying for a Shop List.");
    const { id } = await params;
    const input = Input.parse(await request.json());
    const admin = supabaseAdmin();
    const { data: list, error: listError } = await admin.from("shop_lists")
      .select("id,owner_id,name,status,payment_status,total_cents,delivery_lat,delivery_lng,delivery_address_text")
      .eq("id", id).eq("owner_id", user.id).maybeSingle();
    if (listError) throw listError;
    if (!list) throw new HttpError(404, "Shop List not found.");
    if (!list.delivery_address_text || list.delivery_lat === null || list.delivery_lng === null) {
      throw new HttpError(400, "Choose a delivery address before continuing.");
    }

    const { data: submitted, error: submitError } = await admin.rpc("submit_shop_list", {
      p_list_id: id,
      p_idempotency_key: input.idempotencyKey,
      p_cash_payment: input.paymentOption === "cash_delivery",
    });
    if (submitError) {
      const messages: Record<string, string> = {
        shop_list_items_required: "Add at least one item before continuing.",
        shop_list_not_submittable: "This Shop List is no longer ready for checkout.",
        shop_list_hold_not_configured: "A Shop List holding amount has not been configured yet.",
        shop_list_total_exceeds_payment_limit: "This Shop List total is too high to pay online.",
        shop_list_cash_disabled: "Cash on delivery is not enabled for Shop Lists.",
        shop_list_cash_limit_exceeded: "Cash on delivery Shop Lists are limited to R250.00.",
        shop_list_cash_phone_unverified: "Verify your phone number before choosing cash on delivery.",
      };
      throw new HttpError(409, messages[submitError.message] ?? "Could not prepare your Shop List checkout.");
    }
    if (!submitted) throw new Error("The Shop List checkout did not return a total.");

    if (input.paymentOption === "cash_delivery") {
      const { error: runError } = await admin.from("shop_runs").upsert({ list_id: id, status: "open" }, { onConflict: "list_id", ignoreDuplicates: true });
      if (runError) throw runError;
      return Response.json({ status: "submitted", listId: id });
    }

    if (input.paymentOption === "wallet") {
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
        throw new HttpError(409, "Your Fetcha wallet balance is not enough for this Shop List.", "wallet_insufficient");
      }
      return Response.json({ status: payment?.status ?? "paid", listId: id });
    }

    const { data: priorAttempt, error: priorError } = await admin.from("shop_list_payment_attempts")
      .select("payment_transaction_id,status,redirect_url").eq("idempotency_key", input.idempotencyKey).maybeSingle();
    if (priorError) throw priorError;
    if (priorAttempt) {
      if (priorAttempt.redirect_url) return Response.json({ status: priorAttempt.status, redirectUrl: priorAttempt.redirect_url });
      if (priorAttempt.status === "paid") return Response.json({ status: "paid", listId: id });
      throw new HttpError(409, "This payment is still processing. Refresh your Shop List shortly.");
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
      .update({ payment_option: input.paymentOption }).eq("id", id).eq("owner_id", user.id).eq("status", "submitted");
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
      : process.env.NEXT_PUBLIC_APP_URL ?? origin;
    try {
      const payment = await provider.createCheckout({
        groupId: id,
        reference,
        amountCents: submitted.total_cents,
        paymentMethod: input.paymentOption === "pay_online" ? "eft" : "card",
        paymentOption: input.paymentOption,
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
