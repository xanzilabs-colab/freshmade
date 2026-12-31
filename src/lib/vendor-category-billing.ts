import "server-only";

import { decryptBankAccount, encryptBankAccount } from "@/lib/crypto";
import { HttpError } from "@/lib/errors";
import type { PaymentEvent, PaymentProvider } from "@/lib/payments/types";
import { supabaseAdmin } from "@/lib/supabase/admin";

type Admin = ReturnType<typeof supabaseAdmin>;
type CategoryCharge = {
  id: string;
  vendor_id: string;
  category_id: string;
  reference: string;
  amount_cents: number;
  status: string;
  subscription_code: string | null;
};

function nextMonth(from: Date) {
  const result = new Date(from);
  const day = result.getDate();
  result.setDate(1);
  result.setMonth(result.getMonth() + 1);
  const lastDay = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate();
  result.setDate(Math.min(day, lastDay));
  return result;
}

export async function activateVendorCategorySubscription(
  admin: Admin,
  provider: PaymentProvider,
  reference: string,
  event: PaymentEvent,
) {
  const { data: charge, error } = await admin.from("vendor_category_subscriptions")
    .select("id,vendor_id,category_id,reference,amount_cents,status,subscription_code")
    .eq("reference", reference).maybeSingle();
  if (error) throw error;
  if (!charge) throw new HttpError(404, "Vendor category payment was not found.");
  if (charge.status === "active") return { status: "active" as const };
  if (event.reference !== reference || event.status !== "paid" || event.amountCents !== charge.amount_cents
    || (event.currency && event.currency !== "ZAR")) {
    throw new HttpError(409, "Paystack could not verify the category payment.");
  }
  if (!event.authorizationCode || !event.authorizationReusable || !event.customerCode
    || !provider.createPlan || !provider.createSubscription) {
    await admin.from("vendor_category_subscriptions").update({
      status: "activation_failed",
      provider_reference: event.providerRef ?? reference,
      updated_at: new Date().toISOString(),
    }).eq("id", charge.id).eq("status", "pending_payment");
    if (provider.refund) {
      await provider.refund({
        providerRef: event.providerRef ?? reference,
        amountCents: charge.amount_cents,
        reason: "Vendor category recurring billing could not be activated",
      });
    }
    throw new HttpError(409, "Payment was received, but recurring billing could not be activated. The payment is being refunded.");
  }

  const { data: claimed, error: claimError } = await admin.from("vendor_category_subscriptions")
    .update({ status: "activating", provider_reference: event.providerRef ?? reference, updated_at: new Date().toISOString() })
    .eq("id", charge.id).eq("status", "pending_payment").select("id").maybeSingle();
  if (claimError) throw claimError;
  if (!claimed) {
    const { data: current, error: currentError } = await admin.from("vendor_category_subscriptions")
      .select("status").eq("id", charge.id).single();
    if (currentError) throw currentError;
    if (current.status === "active") return { status: "active" as const };
    return { status: current.status as "activating" | "pending_payment" };
  }

  try {
    const plan = await provider.createPlan({
      name: `Fetcha vendor category ${charge.category_id}`,
      amountCents: charge.amount_cents,
      interval: "monthly",
    });
    const recurring = await provider.createSubscription({
      customerCode: event.customerCode,
      planCode: plan.planCode,
      authorizationCode: event.authorizationCode,
    });
    const start = new Date();
    const periodEnd = recurring.nextPaymentDate ? new Date(recurring.nextPaymentDate) : nextMonth(start);
    if (!Number.isFinite(periodEnd.getTime()) || periodEnd <= start) {
      throw new Error("Paystack returned an invalid next category billing date.");
    }
    const { error: saveError } = await admin.from("vendor_category_subscriptions").update({
      status: "active",
      customer_code: event.customerCode,
      plan_code: plan.planCode,
      subscription_code: recurring.subscriptionCode,
      email_token_enc: recurring.emailToken ? encryptBankAccount(recurring.emailToken) : null,
      authorization_code_enc: encryptBankAccount(event.authorizationCode),
      current_period_start: start.toISOString(),
      current_period_end: periodEnd.toISOString(),
      past_due_since: null,
      updated_at: start.toISOString(),
    }).eq("id", charge.id).eq("status", "activating");
    if (saveError) throw saveError;
    const { error: membershipError } = await admin.from("vendor_category_memberships").update({
      status: "active",
      paid_through: periodEnd.toISOString(),
      past_due_since: null,
      notice_until: null,
      updated_at: start.toISOString(),
    }).eq("vendor_id", charge.vendor_id).eq("category_id", charge.category_id).eq("status", "pending_payment");
    if (membershipError) throw membershipError;
    return { status: "active" as const, periodEnd: periodEnd.toISOString() };
  } catch (reason) {
    const { error: updateError } = await admin.from("vendor_category_subscriptions").update({
      status: "activation_failed",
      updated_at: new Date().toISOString(),
    }).eq("id", charge.id).eq("status", "activating");
    if (updateError) throw updateError;
    await provider.refund({
      providerRef: event.providerRef ?? reference,
      amountCents: charge.amount_cents,
      reason: "Vendor category subscription activation failed",
    });
    throw reason;
  }
}

export async function settleVendorCategoryRenewal(
  admin: Admin,
  charge: CategoryCharge,
  event: PaymentEvent,
) {
  if (!charge.subscription_code || charge.subscription_code !== (event.subscriptionCode ?? event.reference)) {
    throw new HttpError(409, "Paystack returned a mismatched category subscription.");
  }
  if (event.status === "paid") {
    if (event.amountCents !== charge.amount_cents || (event.currency && event.currency !== "ZAR")) {
      throw new HttpError(409, "The category renewal amount does not match the saved subscription.");
    }
    const start = new Date();
    const currentEnd = event.periodEnd ? new Date(event.periodEnd) : nextMonth(start);
    if (!Number.isFinite(currentEnd.getTime()) || currentEnd <= start) {
      throw new HttpError(409, "Paystack returned an invalid category renewal period.");
    }
    const { error } = await admin.from("vendor_category_subscriptions").update({
      status: charge.status === "cancel_at_period_end" ? "cancel_at_period_end" : "active",
      current_period_start: start.toISOString(),
      current_period_end: currentEnd.toISOString(),
      past_due_since: null,
      updated_at: start.toISOString(),
    }).eq("id", charge.id).in("status", ["active", "past_due", "cancel_at_period_end"]);
    if (error) throw error;
    const { error: membershipError } = await admin.from("vendor_category_memberships").update({
      status: "active",
      paid_through: currentEnd.toISOString(),
      past_due_since: null,
      updated_at: start.toISOString(),
    }).eq("vendor_id", charge.vendor_id).eq("category_id", charge.category_id)
      .in("status", ["active", "past_due", "locked"]);
    if (membershipError) throw membershipError;
    return;
  }
  const failedAt = new Date().toISOString();
  const { error } = await admin.from("vendor_category_subscriptions").update({
    status: "past_due",
    past_due_since: failedAt,
    updated_at: failedAt,
  }).eq("id", charge.id).in("status", ["active", "past_due"]);
  if (error) throw error;
  const { error: membershipError } = await admin.from("vendor_category_memberships").update({
    status: "past_due",
    past_due_since: failedAt,
    updated_at: failedAt,
  }).eq("vendor_id", charge.vendor_id).eq("category_id", charge.category_id).eq("status", "active");
  if (membershipError) throw membershipError;
}

export function decryptCategorySubscriptionToken(value: string) {
  return decryptBankAccount(value);
}
