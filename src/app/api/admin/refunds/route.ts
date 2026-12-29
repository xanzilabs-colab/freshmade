import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { getPayments, paymentAccountingProvider } from "@/lib/payments";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Input = z.object({
  orderId: z.string().uuid(),
  amountCents: z.number().int().positive(),
  reason: z.string().trim().min(3).max(400),
});

export async function GET() {
  try {
    await requireRole("admin");
    const admin = supabaseAdmin();
    const [{ data: refunds, error: refundsError }, { data: orders, error: ordersError }] = await Promise.all([
      admin.from("refunds")
        .select("id,order_id,group_id,merchant_subscription_id,amount_cents,reason,provider_ref,status,method,created_at,updated_at")
        .order("created_at", { ascending: false }).limit(100),
      admin.from("orders")
        .select("id,number,service_number,total_cents,status,fulfilment,customer_id,checkout_groups(id,payment_method,payment_option,payment_status,provider_reference)")
        .eq("payment_status", "paid").order("created_at", { ascending: false }).limit(100),
    ]);
    if (refundsError) throw refundsError;
    if (ordersError) throw ordersError;
    const refundIds = (refunds ?? []).map((refund) => refund.id);
    const { data: notifications, error: notificationsError } = refundIds.length
      ? await admin.from("customer_notifications")
        .select("id,refund_id,reply_allowed,closed_at,created_at")
        .in("refund_id", refundIds)
      : { data: [], error: null };
    if (notificationsError) throw notificationsError;
    const notificationIds = (notifications ?? []).map((notification) => notification.id);
    const { data: messages, error: messagesError } = notificationIds.length
      ? await admin.from("notification_messages")
        .select("id,notification_id,author_role,body,created_at")
        .in("notification_id", notificationIds).order("created_at", { ascending: true })
      : { data: [], error: null };
    if (messagesError) throw messagesError;
    const messageIds = (messages ?? []).map((message) => message.id);
    const { data: attachments, error: attachmentsError } = messageIds.length
      ? await admin.from("notification_attachments")
        .select("id,message_id,file_name,mime_type,size_bytes,storage_path")
        .in("message_id", messageIds)
      : { data: [], error: null };
    if (attachmentsError) throw attachmentsError;
    const signedAttachments = await Promise.all((attachments ?? []).map(async (attachment) => {
      const { data, error } = await admin.storage.from("notification-files").createSignedUrl(attachment.storage_path, 300);
      if (error) throw error;
      return { ...attachment, url: data.signedUrl };
    }));
    const attachmentsByMessage = new Map<string, typeof signedAttachments>();
    for (const attachment of signedAttachments) {
      attachmentsByMessage.set(attachment.message_id, [...(attachmentsByMessage.get(attachment.message_id) ?? []), attachment]);
    }
    const messagesByNotification = new Map<string, Array<(typeof messages)[number] & { attachments: typeof signedAttachments }>>();
    for (const message of messages ?? []) {
      messagesByNotification.set(message.notification_id, [
        ...(messagesByNotification.get(message.notification_id) ?? []),
        { ...message, attachments: attachmentsByMessage.get(message.id) ?? [] },
      ]);
    }
    const notificationByRefund = new Map((notifications ?? []).map((notification) => [
      notification.refund_id,
      { ...notification, messages: messagesByNotification.get(notification.id) ?? [] },
    ]));
    const customerIds = [...new Set((orders ?? []).map((order) => order.customer_id))];
    const { data: profiles, error: profilesError } = customerIds.length
      ? await admin.from("profiles").select("id,full_name,phone_e164").in("id", customerIds)
      : { data: [], error: null };
    if (profilesError) throw profilesError;
    const profileById = new Map((profiles ?? []).map((profile) => [profile.id, profile]));
    return Response.json({
      refunds: (refunds ?? []).map((refund) => ({
        ...refund,
        customer_id: (orders ?? []).find((order) => order.id === refund.order_id)?.customer_id ?? null,
        notification: notificationByRefund.get(refund.id) ?? null,
      })),
      eligibleOrders: (orders ?? []).map((order) => ({ ...order, customer: profileById.get(order.customer_id) ?? null })),
    });
  } catch (error) {
    return toResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireRole("admin");
    const input = Input.parse(await request.json());
    const admin = supabaseAdmin();
    const { data: order, error: orderError } = await admin.from("orders")
      .select("id,customer_id,total_cents,payment_method,payment_option,payment_status,group_id")
      .eq("id", input.orderId).maybeSingle();
    if (orderError) throw orderError;
    if (!order || order.payment_status !== "paid") throw new HttpError(409, "Only paid orders can be refunded.");
    if (input.amountCents > order.total_cents) throw new HttpError(400, "Refund amount cannot exceed the order total.");
    const { data: prior, error: priorError } = await admin.from("refunds")
      .select("amount_cents").eq("order_id", order.id).neq("status", "failed");
    if (priorError) throw priorError;
    const alreadyRefunded = (prior ?? []).reduce((sum, refund) => sum + refund.amount_cents, 0);
    if (alreadyRefunded + input.amountCents > order.total_cents) throw new HttpError(409, "The refund would exceed the order total.");

    const { data: group, error: groupError } = await admin.from("checkout_groups")
      .select("provider").eq("id", order.group_id).single();
    if (groupError) throw groupError;
    if (group.provider === "wallet") {
      const { data: result, error: walletRefundError } = await admin.rpc("refund_customer_wallet_order", {
        p_order: order.id,
        p_amount_cents: input.amountCents,
        p_reason: input.reason,
        p_admin: user.id,
      });
      if (walletRefundError) {
        const messages: Record<string, string> = {
          wallet_refund_order_not_payable: "Only paid wallet orders can be refunded.",
          order_not_paid_from_wallet: "This order was not paid from a Fetcha wallet.",
          invalid_wallet_refund_amount: "Enter a valid refund amount for this order.",
          wallet_refund_exceeds_order_total: "The refund would exceed the order total.",
          wallet_not_found: "The customer's Fetcha wallet could not be found.",
        };
        throw new HttpError(409, messages[walletRefundError.message] ?? "Could not refund this wallet payment.");
      }
      return Response.json({ refund: { id: (result as { refundId?: string } | null)?.refundId } });
    }

    const manual = ["cash_delivery", "card_delivery", "cash_collection", "card_collection"].includes(order.payment_option);
    const { data: transaction } = await admin.from("payment_transactions")
      .select("id,provider_reference")
      .eq("group_id", order.group_id).eq("payment_type", "order").maybeSingle();
    if (!manual && !transaction?.provider_reference) throw new HttpError(409, "The original Paystack transaction is unavailable.");

    let providerRef: string | null = null;
    let status = "pending";
    let method = "paystack";
    if (manual && order.payment_method === "cash") {
      const { error: notificationError } = await admin.from("customer_notifications").insert({
        customer_id: order.customer_id,
        order_id: order.id,
        subject: "Refund update",
        body: `An admin has approved a ${input.amountCents / 100} refund for your cash order. ${input.reason}`,
        reply_allowed: true,
      });
      if (notificationError) throw notificationError;
    } else if (!manual) {
      const provider = getPayments();
      const refund = await provider.refund({
        providerRef: transaction!.provider_reference!,
        amountCents: input.amountCents,
        reason: input.reason,
      });
      providerRef = refund.refundRef;
      status = "processing";
      method = paymentAccountingProvider(provider.name);
    } else {
      const { data: bank, error: bankError } = await admin.from("customer_bank_details")
        .select("bank_code,account_number_enc").eq("customer_id", order.customer_id).maybeSingle();
      if (bankError) throw bankError;
      if (!bank) {
        const { error: notificationError } = await admin.from("customer_notifications").insert({
          customer_id: order.customer_id,
          order_id: order.id,
          subject: "Bank details needed for refund",
          body: `An admin has approved a ${input.amountCents / 100} refund. Reply with your bank confirmation letter or account details.`,
          reply_allowed: true,
        });
        if (notificationError) throw notificationError;
      } else {
        const provider = getPayments();
        if (!provider.createTransferRecipient || !provider.transfer) throw new HttpError(503, "Refund transfers are not configured.");
        const { decryptBankAccount } = await import("@/lib/crypto");
        const recipient = await provider.createTransferRecipient({
          name: "Fetcha customer",
          accountNumber: decryptBankAccount(bank.account_number_enc),
          bankCode: bank.bank_code,
        });
        const transfer = await provider.transfer({
          reference: `refund-${order.id}-${Date.now()}`,
          amountCents: input.amountCents,
          recipientCode: recipient.recipientCode,
          reason: input.reason,
        });
        providerRef = transfer.providerRef;
        status = "processing";
        method = "bank_transfer";
      }
    }

    const { data: refund, error: refundError } = await admin.from("refunds").insert({
      order_id: order.id,
      group_id: order.group_id,
      payment_transaction_id: transaction?.id ?? null,
      amount_cents: input.amountCents,
      reason: input.reason,
      provider_ref: providerRef,
      status,
      method,
      initiated_by: user.id,
    }).select("id").single();
    if (refundError) throw refundError;
    return Response.json({ refund });
  } catch (error) {
    return toResponse(error);
  }
}
