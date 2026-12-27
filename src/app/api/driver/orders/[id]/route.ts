import { z } from "zod";
import { after } from "next/server";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { dispatchOutbox, notifyOrderEvent } from "@/lib/notify";
import { transitionOrder } from "@/lib/orders";
import { geoPointWkt } from "@/lib/geo";
import { requireDriverOnboardingComplete } from "@/lib/driver-onboarding";

const Action = z.object({
  action: z.enum(["picked_up", "on_the_way", "driver_outside", "delivered"]),
  pin: z.string().optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  accuracy: z.number().min(0).max(100).optional(),
});
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireRole("driver");
    await requireDriverOnboardingComplete(user.id);
    const { id } = await params;
    const { action, pin, lat, lng, accuracy } = Action.parse(await request.json());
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
    if (action === "on_the_way" && lat !== undefined && lng !== undefined && accuracy !== undefined) {
      const updatedAt = new Date().toISOString();
      const admin = supabaseAdmin();
      const [{ error: profileError }, { error: trackingError }] = await Promise.all([
        admin.from("driver_profiles").update({
          last_location: geoPointWkt({ lat, lng }),
          last_seen_at: updatedAt,
        }).eq("user_id", user.id),
        admin.from("order_tracking_locations").upsert({
          order_id: id,
          customer_id: order.customer_id,
          driver_id: user.id,
          lat,
          lng,
          updated_at: updatedAt,
        }, { onConflict: "order_id" }),
      ]);
      if (profileError) throw profileError;
      if (trackingError) throw trackingError;
    }
    return Response.json({ order });
  } catch (error) { return toResponse(error); }
}
