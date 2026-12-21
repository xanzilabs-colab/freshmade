import { z } from "zod";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { parcelStatusLabel } from "@/lib/parcel-notifications";

const Token = z.string().regex(/^[a-f0-9]{64}$/);

export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await params;
    if (!Token.safeParse(token).success) throw new HttpError(404, "Parcel tracking link is invalid.");
    const { data, error } = await supabaseAdmin().from("parcel_deliveries")
      .select("id,service_number,status,parcel_size,requested_at,assigned_at,picked_up_at,out_for_delivery_at,driver_arrived_at,delivered_at")
      .eq("tracking_token", token)
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new HttpError(404, "Parcel tracking link is invalid or expired.");
    return Response.json({
      parcel: {
        ...data,
        status_label: parcelStatusLabel(data.status, data.driver_arrived_at),
      },
    }, {
      headers: {
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
      },
    });
  } catch (error) {
    return toResponse(error);
  }
}
