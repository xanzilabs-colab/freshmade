import { z } from "zod";
import { requireCustomer } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { dispatchOutbox, notifyOrderEvent } from "@/lib/notify";

const Input = z.object({ groupId: z.string().uuid(), outcome: z.enum(["paid", "failed"]).default("paid") });

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  if (process.env.NODE_ENV === "production" || (process.env.PAYMENT_PROVIDER ?? "mock") !== "mock") return Response.json({ error: "Mock payment is disabled." }, { status: 404 });
  try {
    const user = await requireCustomer();
    const { groupId, outcome } = Input.parse(await request.json());
    const admin = supabaseAdmin();
    const { data: group, error: groupError } = await admin.from("checkout_groups").select("id,customer_id,payment_status,total_cents").eq("id", groupId).single();
    if (groupError || group.customer_id !== user.id) throw new HttpError(404, "Payment was not found.");
    const { data, error } = outcome === "paid"
      ? await admin.rpc("mark_group_paid", { p_group: groupId, p_provider: "mock", p_reference: `mock-${groupId}` })
      : await admin.rpc("fail_group_payment", { p_group: groupId, p_provider: "mock", p_reference: `mock-${groupId}` });
    if (error) throw error;
    if (outcome === "failed") {
      const { data: orders, error: ordersError } = await admin.from("orders").select("id").eq("group_id", groupId);
      if (ordersError) throw ordersError;
      return Response.json({ status: data, orderId: orders?.[0]?.id });
    }
    if (data === "late") {
      const { error: refundError } = await admin.from("checkout_groups").update({ payment_status: "refunded" }).eq("id", groupId);
      if (refundError) throw refundError;
      const { error: refundRecordError } = await admin.from("refunds").insert({ group_id: groupId, amount_cents: group.total_cents, reason: "Late payment automatically reversed by mock provider.", status: "done", provider_ref: `mock-late-refund-${groupId}` });
      if (refundRecordError) throw refundRecordError;
      throw new HttpError(409, "This checkout expired. The late payment was reversed.");
    }
    const { data: orders, error: ordersError } = await admin.from("orders").select("id").eq("group_id", groupId);
    if (ordersError) throw ordersError;
    if (data === "ok") {
      for (const order of orders ?? []) await notifyOrderEvent(order.id, "awaiting_vendor");
      await dispatchOutbox(5, { channel: "whatsapp", vendorOrdersOnly: true });
    }
    const order = orders?.[0];
    return Response.json({ status: data, orderId: order?.id });
  } catch (error) {
    return toResponse(error);
  }
}
