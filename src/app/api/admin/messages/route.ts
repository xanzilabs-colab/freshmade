import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Input = z.object({
  refundId: z.string().uuid(),
  body: z.string().trim().min(1).max(4000),
  replyAllowed: z.boolean().default(false),
});

export async function POST(request: Request) {
  try {
    const user = await requireRole("admin");
    const input = Input.parse(await request.json());
    const admin = supabaseAdmin();
    const { data: refund, error } = await admin.from("refunds")
      .select("id,order_id,customer_notifications(id)")
      .eq("id", input.refundId).maybeSingle();
    if (error) throw error;
    if (!refund) throw new HttpError(404, "Refund not found.");
    const { data: order, error: orderError } = await admin.from("orders")
      .select("customer_id").eq("id", refund.order_id!).maybeSingle();
    if (orderError) throw orderError;
    if (!order) throw new HttpError(404, "Order not found.");
    const { data: notification, error: notificationError } = await admin.from("customer_notifications").insert({
      customer_id: order.customer_id,
      order_id: refund.order_id,
      refund_id: refund.id,
      subject: "Refund update",
      body: input.body,
      reply_allowed: input.replyAllowed,
    }).select("id").single();
    if (notificationError) throw notificationError;
    const { error: messageError } = await admin.from("notification_messages").insert({
      notification_id: notification.id,
      author_id: user.id,
      author_role: "admin",
      body: input.body,
    });
    if (messageError) throw messageError;
    return Response.json({ notificationId: notification.id });
  } catch (error) {
    return toResponse(error);
  }
}
