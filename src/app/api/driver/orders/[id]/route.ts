import { z } from "zod";
import { after } from "next/server";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { dispatchOutbox, notifyOrderEvent } from "@/lib/notify";
import { transitionOrder } from "@/lib/orders";

const Action = z.object({ action: z.enum(["picked_up", "on_the_way", "driver_outside", "delivered"]), pin: z.string().optional() });
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireRole("driver");
    const { id } = await params;
    const { action, pin } = Action.parse(await request.json());
    if (action === "driver_outside") {
      const { data, error } = await supabaseAdmin().rpc("mark_order_driver_outside", {
        p_order_id: id,
        p_driver_id: user.id,
      });
      if (error?.message.includes("order_driver_mismatch")) throw new HttpError(403, "This delivery is not assigned to you.");
      if (error?.message.includes("order_transition_invalid")) throw new HttpError(409, "Mark yourself outside after starting the delivery.");
      if (error) throw error;
      if (!data.is_demo) {
        await notifyOrderEvent(id, "driver_outside", { dispatch: false });
        after(async () => {
          try {
            await dispatchOutbox(10, { channel: "whatsapp", orderId: id });
            await dispatchOutbox(50, { channel: "push", orderId: id });
          } catch (dispatchError) {
            console.error("Could not dispatch driver-outside order notifications.", dispatchError);
          }
        });
      }
      return Response.json({ order: data });
    }
    const to = action === "picked_up" ? "picked_up" : action === "on_the_way" ? "out_for_delivery" : "delivered";
    const order = await transitionOrder({ orderId: id, to, actor: { role: "driver", userId: user.id }, ...(pin ? { pin } : {}) });
    return Response.json({ order });
  } catch (error) { return toResponse(error); }
}
