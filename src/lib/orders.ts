import "server-only";
import { randomInt, timingSafeEqual } from "node:crypto";
import { HttpError } from "./errors";
import { canTransition } from "./order-transitions";
import { supabaseAdmin } from "./supabase/admin";
import { advanceVendorOrderQueue, notifyOrderEvent } from "./notify";

export type OrderStatus = "pending_payment" | "awaiting_payment_confirmation" | "confirmed" | "scheduled" | "awaiting_vendor" | "preparing" | "ready" | "picked_up" | "out_for_delivery" | "delivered" | "collected" | "declined" | "cancelled" | "expired" | "refunded" | "no_show";

type Actor = { role: "vendor"; vendorId: string } | { role: "driver"; userId: string } | { role: "customer"; userId: string } | { role: "admin"; userId: string } | { role: "system" };

async function verifyCustomerPin(orderId: string, value: string) {
  const admin = supabaseAdmin();
  const { data: pin, error } = await admin.from("order_pins").select("pin,attempts").eq("order_id", orderId).eq("kind", "customer").maybeSingle();
  if (error) throw error;
  if (!pin) throw new HttpError(409, "No handover code has been issued.");
  if (pin.attempts >= 5) throw new HttpError(429, "Too many wrong codes. Contact support.");
  const supplied = Buffer.from(value.replace(/\D/g, ""));
  const expected = Buffer.from(pin.pin);
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    const { error: updateError } = await admin.from("order_pins").update({ attempts: pin.attempts + 1 }).eq("order_id", orderId).eq("kind", "customer");
    if (updateError) throw updateError;
    throw new HttpError(400, "Wrong delivery code.");
  }
}

async function issuePins(order: { id: string; fulfilment: string }) {
  const rows = order.fulfilment === "delivery"
    ? [{ order_id: order.id, kind: "pickup", pin: String(randomInt(0, 1_000_000)).padStart(6, "0") }, { order_id: order.id, kind: "customer", pin: String(randomInt(0, 1_000_000)).padStart(6, "0") }]
    : [{ order_id: order.id, kind: "customer", pin: String(randomInt(0, 1_000_000)).padStart(6, "0") }];
  const { error } = await supabaseAdmin().from("order_pins").upsert(rows, { onConflict: "order_id,kind", ignoreDuplicates: true });
  if (error) throw error;
}

export async function transitionOrder(input: { orderId: string; to: OrderStatus; actor: Actor; note?: string; pin?: string; prepMinutes?: number }) {
  const admin = supabaseAdmin();
  const { data: current, error: readError } = await admin.from("orders").select("*").eq("id", input.orderId).single();
  if (readError || !current) throw new HttpError(404, "Order not found.");
  if (!canTransition(current.status, input.to, input.actor.role)) throw new HttpError(409, `This order cannot move from ${current.status} to ${input.to}.`);
  if (input.actor.role === "vendor" && current.vendor_id !== input.actor.vendorId) throw new HttpError(403, "This is not your order.");
  if (input.actor.role === "customer" && current.customer_id !== input.actor.userId) throw new HttpError(403, "This is not your order.");
  if (input.actor.role === "driver" && current.driver_id !== input.actor.userId) throw new HttpError(403, "Claim this delivery first.");
  if (input.actor.role === "driver") {
    const { data: driver, error: driverError } = await admin.from("driver_profiles")
      .select("is_demo,is_livestock_courier,vehicle_type").eq("user_id", input.actor.userId).single();
    if (driverError) throw driverError;
    if (driver.is_demo !== current.is_demo) throw new HttpError(403, "This delivery is not available in your driver workspace.");
    if (current.is_livestock_order && (!driver.is_livestock_courier || driver.vehicle_type !== "van")) {
      throw new HttpError(403, "Live Stock deliveries can only be completed by the platform's dedicated logistics van.");
    }
  }
  if (input.to === "picked_up" && current.fulfilment !== "delivery") throw new HttpError(409, "This is not a delivery order.");
  if (input.to === "collected" && current.fulfilment !== "collection") throw new HttpError(409, "This is not a collection order.");
  if (["delivered", "collected"].includes(input.to) && current.payment_status !== "paid") {
    const { data: paymentNotCollected, error: paymentCheckError } = await admin.from("payment_confirmations")
      .select("id").eq("order_id", current.id).eq("outcome", "not_collected").maybeSingle();
    if (paymentCheckError) throw paymentCheckError;
    if (!paymentNotCollected) throw new HttpError(409, "Confirm payment received or payment not collected before completing this order.");
  }
  if (input.to === "delivered" && input.actor.role === "driver") {
    if (!input.pin) throw new HttpError(400, "Enter the customer's delivery code.");
    await verifyCustomerPin(current.id, input.pin);
  }
  if (input.to === "collected" && (input.actor.role === "vendor" || input.actor.role === "admin") && input.pin) {
    await verifyCustomerPin(current.id, input.pin);
  }
  if (input.to === "no_show") {
    if (current.fulfilment !== "collection") throw new HttpError(409, "No-shows apply to collection orders only.");
    if (!current.ready_at || Date.now() - new Date(current.ready_at).getTime() < 45 * 60_000) throw new HttpError(409, "Wait 45 minutes after the order is ready before marking a no-show.");
  }

  const now = new Date().toISOString();
  const stamps: Partial<Record<OrderStatus, string>> = { preparing: "accepted_at", ready: "ready_at", picked_up: "picked_up_at", out_for_delivery: "out_for_delivery_at", delivered: "delivered_at", collected: "delivered_at", declined: "cancelled_at", cancelled: "cancelled_at" };
  const patch: Record<string, unknown> = {
    status: input.to,
    ...(stamps[input.to] ? { [stamps[input.to]!]: now } : {}),
    ...(input.note ? { cancel_reason: input.note.slice(0, 300) } : {}),
    ...(input.to === "preparing" && input.prepMinutes !== undefined ? { prep_minutes: input.prepMinutes, ready_eta: new Date(Date.now() + input.prepMinutes * 60_000).toISOString() } : {}),
    ...(input.to === "ready" ? { ready_eta: now } : {}),
  };
  const { data: updated, error: updateError } = await admin.from("orders").update(patch).eq("id", current.id).eq("status", current.status).select("*").maybeSingle();
  if (updateError) throw updateError;
  if (!updated) throw new HttpError(409, "Order changed. Refresh and try again.");
  const { error: eventError } = await admin.from("order_events").insert({
    order_id: current.id,
    actor_id: "userId" in input.actor ? input.actor.userId : null,
    actor_role: input.actor.role,
    from_status: current.status,
    to_status: input.to,
    note: input.note ?? null,
  });
  if (eventError) throw eventError;
  if (input.to === "ready") await issuePins(updated);
  if (["declined", "cancelled", "expired"].includes(input.to)) {
    const { error } = await admin.rpc("release_order_stock", { p_order: current.id });
    if (error) throw error;
    const { data: group, error: groupError } = await admin.from("checkout_groups")
      .select("id,payment_status,service_fee_cents").eq("id", current.group_id).single();
    if (groupError) throw groupError;
    if (group.payment_status === "paid") {
      const { count, error: countError } = await admin.from("orders").select("id", { count: "exact", head: true })
        .eq("group_id", current.group_id).not("status", "in", "(declined,cancelled,expired,refunded)");
      if (countError) throw countError;
      const amount = current.total_cents + (count === 0 ? group.service_fee_cents : 0);
      const { data: refund, error: refundError } = await admin.from("refunds").insert({
        order_id: current.id,
        group_id: current.group_id,
        amount_cents: amount,
        reason: input.note ?? input.to,
        status: process.env.PAYMENT_PROVIDER === "mock" && process.env.NODE_ENV !== "production" ? "done" : "pending",
        provider_ref: process.env.PAYMENT_PROVIDER === "mock" && process.env.NODE_ENV !== "production" ? `mock-refund-${current.id}` : null,
      }).select("id").single();
      if (refundError) throw refundError;
      const { error: ledgerError } = await admin.from("ledger_entries").update({ voided_at: now }).eq("order_id", current.id).eq("type", "sale").is("voided_at", null);
      if (ledgerError) throw ledgerError;
      const { error: paymentError } = await admin.from("checkout_groups").update({ payment_status: count === 0 ? "refunded" : "partially_refunded" }).eq("id", group.id);
      if (paymentError) throw paymentError;
      if (!refund) throw new Error("Refund record was not created.");
    }
  }
  if (["delivered", "collected", "no_show"].includes(input.to)) {
    const { error } = await admin.from("ledger_entries").update({ available_at: new Date(Date.now() + 60 * 60_000).toISOString() })
      .eq("order_id", current.id).eq("type", "sale").is("available_at", null);
    if (error) throw error;
  }
  if (input.to === "delivered" && input.actor.role === "driver" && current.is_demo) {
    const { error } = await admin.from("driver_demo_wallet_entries").update({ status: "available", memo: "Fictional demo delivery completed; not withdrawable." })
      .eq("driver_id", input.actor.userId).eq("order_id", current.id).eq("status", "pending");
    if (error) throw error;
  }
  if (!current.is_demo) await notifyOrderEvent(current.id, input.to);
  if (input.to === "ready" && input.actor.role === "vendor") {
    await advanceVendorOrderQueue(current.vendor_id);
  }
  return updated;
}

export async function vendorAccept(orderId: string, vendorId: string, prepMinutes?: number) {
  const admin = supabaseAdmin();
  const { data: order, error } = await admin.from("orders").select("id,is_immediate,vendor_id,prep_minutes").eq("id", orderId).single();
  if (error || !order || order.vendor_id !== vendorId) throw new HttpError(403, "This is not your order.");
  const { data: vendor, error: vendorError } = await admin.from("vendors").select("department").eq("id", vendorId).single();
  if (vendorError || !vendor) throw new HttpError(403, "This vendor profile could not be loaded.");
  let effectivePrepMinutes = prepMinutes ?? order.prep_minutes;
  if (effectivePrepMinutes === null || effectivePrepMinutes === undefined) {
    const { data: vendor, error: vendorError } = await admin.from("vendors").select("default_prep_minutes").eq("id", vendorId).single();
    if (vendorError) throw vendorError;
    effectivePrepMinutes = vendor.default_prep_minutes;
  }
  return transitionOrder({
    orderId,
    to: vendor.department === "shop" ? "preparing" : order.is_immediate ? "ready" : "preparing",
    actor: { role: "vendor", vendorId },
    prepMinutes: effectivePrepMinutes,
  });
}
