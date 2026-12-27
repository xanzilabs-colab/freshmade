import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { notifyParcelEvent } from "@/lib/notify";
import { requireDriverOnboardingComplete } from "@/lib/driver-onboarding";

const Claim = z.object({ parcelId: z.string().uuid() });

export async function POST(request: Request) {
  try {
    const user = await requireRole("driver");
    await requireDriverOnboardingComplete(user.id);
    const { parcelId } = Claim.parse(await request.json());
    const { data, error } = await supabaseAdmin().rpc("claim_parcel_delivery", {
      p_parcel_id: parcelId,
      p_driver_id: user.id,
    });
    if (error?.message.includes("cod_unavailable")) throw new HttpError(409, "Parcel cash collection is paused until your unremitted cash debt drops below R500.");
    if (error?.message.includes("parcel_unavailable")) throw new HttpError(409, "Another driver has claimed this parcel. Refresh the board.");
    if (error?.message.includes("parcel_driver_required")) throw new HttpError(403, "Parcel deliveries are not available to demo drivers.");
    if (error) throw error;
    const parcel = data as { id: string; status: string; assigned_at: string };
    await notifyParcelEvent(parcel.id, "assigned");
    return Response.json({ parcel: { id: parcel.id, status: parcel.status, assigned_at: parcel.assigned_at } });
  } catch (error) {
    return toResponse(error);
  }
}
