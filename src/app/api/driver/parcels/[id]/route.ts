import { z } from "zod";
import { after } from "next/server";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { dispatchOutbox, notifyParcelEvent } from "@/lib/notify";

const Input = z.object({
  action: z.enum(["collect_cash", "collect_card", "picked_up", "on_the_way", "driver_outside", "delivered"]),
  pin: z.string().regex(/^\d{6}$/).optional(),
});

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireRole("driver");
    const { id } = await params;
    const parcelId = z.string().uuid().parse(id);
    const input = Input.parse(await request.json());
    const admin = supabaseAdmin();
    if (input.action === "driver_outside") {
      const { data, error } = await admin.rpc("mark_parcel_driver_outside", {
        p_parcel_id: parcelId,
        p_driver_id: user.id,
      });
      if (error?.message.includes("parcel_driver_mismatch")) throw new HttpError(403, "This parcel is not assigned to you.");
      if (error?.message.includes("parcel_transition_invalid")) throw new HttpError(409, "Mark yourself outside after starting the delivery.");
      if (error) throw error;
      await notifyParcelEvent(parcelId, "driver_outside", {}, { dispatch: false });
      after(async () => {
        try {
          await dispatchOutbox(10, { channel: "whatsapp", parcelId });
          await dispatchOutbox(10, { channel: "push", parcelId });
        } catch (dispatchError) {
          console.error("Could not dispatch driver-outside parcel notifications.", dispatchError);
        }
      });
      return Response.json({ parcel: { id: data.id, status: data.status, driver_arrived_at: data.driver_arrived_at } });
    }

    const { data, error } = await admin.rpc("transition_parcel_delivery", {
      p_parcel_id: parcelId,
      p_driver_id: user.id,
      p_action: input.action,
      p_pin: input.pin ?? null,
    });
    if (error?.message.includes("parcel_driver_mismatch")) throw new HttpError(403, "This parcel is not assigned to you.");
    if (error?.message.includes("parcel_pin_locked")) throw new HttpError(429, "PIN verification is locked. Contact support.");
    if (error?.message.includes("parcel_transition_invalid")) throw new HttpError(409, "This parcel has moved to another step. Refresh your board.");
    if (error?.message.includes("parcel_payment_required")) throw new HttpError(409, "Confirm that the cash fare has been collected before continuing.");
    if (error?.message.includes("parcel_action_invalid")) throw new HttpError(400, "That parcel update is not supported.");
    if (error) throw error;
    if (input.action === "collect_cash" || input.action === "collect_card") {
      await notifyParcelEvent(parcelId, input.action === "collect_cash" ? "cash_collected" : "card_collected");
      return Response.json({
        parcel: {
          id: data.id,
          status: data.status,
          payment_status: data.payment_status,
          payment_collected_at: data.payment_collected_at,
          payment_received_method: data.payment_received_method,
          cash_collected_at: data.cash_collected_at,
        },
      });
    }
    const expectedStatus = { picked_up: "picked_up", on_the_way: "out_for_delivery", delivered: "delivered" }[input.action];
    if (data.status !== expectedStatus) throw new HttpError(400, "That handover code is incorrect. Check with the sender or recipient and try again.");
    await notifyParcelEvent(parcelId, input.action === "on_the_way" ? "out_for_delivery" : input.action);
    return Response.json({ parcel: { id: data.id, status: data.status } });
  } catch (error) {
    return toResponse(error);
  }
}
