import { getPayments } from "@/lib/payments";
import { toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { notifyOrderEvent } from "@/lib/notify";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const raw = await request.text();
  try {
    const provider = getPayments();
    const event = await provider.parseWebhook(raw, request.headers);
    if (!event) return new Response("invalid payment webhook", { status: 400 });
    const admin = supabaseAdmin();
    const { error: insertError } = await admin.from("payment_events").insert({
      provider: provider.name,
      provider_event_id: event.eventId,
      group_id: event.reference,
      payload: JSON.parse(raw),
    });
    if (insertError?.code === "23505") {
      const { data: priorEvent, error: priorError } = await admin.from("payment_events")
        .select("processed_at").eq("provider", provider.name).eq("provider_event_id", event.eventId).maybeSingle();
      if (priorError) throw priorError;
      if (priorEvent?.processed_at) return new Response("duplicate", { status: 200 });
    } else if (insertError) throw insertError;

    const { data: group, error: groupError } = await admin.from("checkout_groups")
      .select("id,total_cents,payment_status").eq("id", event.reference).maybeSingle();
    if (groupError) throw groupError;
    if (!group) return new Response("unknown payment reference", { status: 200 });
    if (event.amountCents !== group.total_cents) {
      console.error("Payment amount mismatch; manual review required.", { eventId: event.eventId, groupId: group.id, expected: group.total_cents, received: event.amountCents });
      return new Response("amount mismatch; manual review required", { status: 200 });
    }

    if (event.status === "paid") {
      const { data: result, error } = await admin.rpc("mark_group_paid", {
        p_group: group.id, p_provider: provider.name, p_reference: event.providerRef ?? event.eventId,
      });
      if (error) throw error;
      if (result === "ok") {
        const { data: orders, error: ordersError } = await admin.from("orders").select("id").eq("group_id", group.id);
        if (ordersError) throw ordersError;
        for (const order of orders ?? []) await notifyOrderEvent(order.id, "awaiting_vendor");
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
    } else if (event.status === "failed") {
      const { error } = await admin.rpc("fail_group_payment", {
        p_group: group.id, p_provider: provider.name, p_reference: event.providerRef ?? event.eventId,
      });
      if (error) throw error;
    }

    const { error: processedError } = await admin.from("payment_events").update({ processed_at: new Date().toISOString() })
      .eq("provider", provider.name).eq("provider_event_id", event.eventId);
    if (processedError) throw processedError;
    return new Response("ok", { status: 200 });
  } catch (error) { return toResponse(error); }
}
