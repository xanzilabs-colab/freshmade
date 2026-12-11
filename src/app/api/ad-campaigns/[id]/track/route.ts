import { z } from "zod";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Input = z.object({ type: z.enum(["impression", "click"]) });

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const { type } = Input.parse(await request.json());
    const admin = supabaseAdmin();
    const column = type === "impression" ? "impressions_count" : "clicks_count";
    const { data, error } = await admin.rpc("increment_ad_campaign_tracking", {
      p_campaign: id,
      p_column: column,
    });
    if (error) throw error;
    if (!data) throw new HttpError(404, "Campaign not found.");
    return Response.json({ tracked: true });
  } catch (error) {
    return toResponse(error);
  }
}
