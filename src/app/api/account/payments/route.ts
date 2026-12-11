import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireCustomer } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { getPayments, paymentAccountingProvider } from "@/lib/payments";
import { paystackMode } from "@/lib/payments/paystack";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Input = z.discriminatedUnion("action", [
  z.object({ action: z.literal("add"), nickname: z.string().trim().max(40).optional(), email: z.string().trim().email().max(254) }),
  z.object({ action: z.literal("default"), paymentMethodId: z.string().uuid() }),
  z.object({ action: z.literal("delete"), paymentMethodId: z.string().uuid() }),
]);

export async function GET() {
  try {
    const user = await requireCustomer();
    const { data, error } = await supabaseAdmin().from("payment_methods")
      .select("id,brand,last4,exp_month,exp_year,bank,nickname,is_default,created_at")
      .eq("customer_id", user.id).order("is_default", { ascending: false }).order("created_at", { ascending: false });
    if (error) throw error;
    return Response.json({ paymentMethods: data ?? [] });
  } catch (error) {
    return toResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireCustomer();
    const input = Input.parse(await request.json());
    const admin = supabaseAdmin();
    if (input.action === "default") {
      const { data: selected, error: selectedError } = await admin.from("payment_methods")
        .select("id").eq("id", input.paymentMethodId).eq("customer_id", user.id).maybeSingle();
      if (selectedError) throw selectedError;
      if (!selected) throw new HttpError(404, "Saved card not found.");
      const { error: clearError } = await admin.from("payment_methods")
        .update({ is_default: false }).eq("customer_id", user.id);
      if (clearError) throw clearError;
      const { error } = await admin.from("payment_methods")
        .update({ is_default: true }).eq("id", input.paymentMethodId).eq("customer_id", user.id);
      if (error) throw error;
      return Response.json({ saved: true });
    }
    if (input.action === "delete") {
      const { data: selected, error: selectedError } = await admin.from("payment_methods")
        .select("id,authorization_code_enc,is_default").eq("id", input.paymentMethodId).eq("customer_id", user.id).maybeSingle();
      if (selectedError) throw selectedError;
      if (!selected) throw new HttpError(404, "Saved card not found.");
      const provider = getPayments();
      if (provider.deactivateAuthorization) {
        const { decryptBankAccount } = await import("@/lib/crypto");
        await provider.deactivateAuthorization(decryptBankAccount(selected.authorization_code_enc));
      }
      const { error } = await admin.from("payment_methods").delete()
        .eq("id", input.paymentMethodId).eq("customer_id", user.id);
      if (error) throw error;
      if (selected.is_default) {
        const { data: next, error: nextError } = await admin.from("payment_methods")
          .select("id").eq("customer_id", user.id).order("created_at", { ascending: false }).limit(1).maybeSingle();
        if (nextError) throw nextError;
        if (next) {
          const { error: defaultError } = await admin.from("payment_methods")
            .update({ is_default: true }).eq("id", next.id);
          if (defaultError) throw defaultError;
        }
      }
      return Response.json({ deleted: true });
    }

    const provider = getPayments();
    if (!provider.createCheckout) throw new HttpError(503, "Card setup is not configured.");
    const reference = randomUUID();
    const amountCents = 500;
    const { data: transaction, error: transactionError } = await admin.from("payment_transactions").insert({
      reference,
      customer_id: user.id,
      payment_type: "verification",
      amount_cents: amountCents,
      provider: "paystack",
      channel: "card",
      save_card: true,
      card_nickname: input.nickname || null,
    }).select("id").single();
    if (transactionError) throw transactionError;
    const origin = new URL(request.url).origin;
    const payment = await provider.createCheckout({
      groupId: reference,
      reference,
      amountCents,
      paymentMethod: "card",
      paymentOption: "card",
      saveCard: true,
      cardNickname: input.nickname,
      customer: { name: "FreshMade customer", email: input.email, phone: "" },
      metadata: {
        transaction_id: transaction.id,
        transaction_type: "verification",
        customer_id: user.id,
        save_card: true,
      },
      returnUrl: `${origin}/api/payments/return?reference=${reference}&verification=1`,
      cancelUrl: `${origin}/account/payments`,
      notifyUrl: `${origin}/api/webhooks/payments`,
    });
    if (!payment.redirectUrl) throw new HttpError(502, "Paystack did not return a card setup URL.");
    const { error: updateError } = await admin.from("payment_transactions")
      .update({ provider_reference: payment.providerRef, status: "pending" })
      .eq("id", transaction.id);
    if (updateError) throw updateError;
    return Response.json({
      redirectUrl: payment.redirectUrl,
      provider: paymentAccountingProvider(provider.name),
      mode: paystackMode(),
    });
  } catch (error) {
    return toResponse(error);
  }
}
