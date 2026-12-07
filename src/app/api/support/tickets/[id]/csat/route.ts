import { z } from "zod";
import { HttpError, toResponse } from "@/lib/errors";
import { supportActor, writeSupportEvent } from "@/lib/support";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Input = z.object({
  score: z.number().int().min(1).max(5),
  comment: z.string().trim().max(1000).optional(),
});

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await supportActor();
    const { id } = await params;
    const input = Input.parse(await request.json());
    const admin = supabaseAdmin();
    const { data: ticket, error: readError } = await admin.from("tickets")
      .select("id,reporter_id,status,csat").eq("id", id).maybeSingle();
    if (readError) throw readError;
    if (!ticket || ticket.reporter_id !== actor.userId) throw new HttpError(404, "Request not found.");
    if (!["resolved", "closed"].includes(ticket.status)) throw new HttpError(409, "Rate this request after it is resolved.");
    if (ticket.csat !== null) throw new HttpError(409, "You have already rated this request.");
    const { data: updated, error } = await admin.from("tickets").update({ csat: input.score, csat_comment: input.comment ?? null })
      .eq("id", id).eq("reporter_id", actor.userId).is("csat", null).select("id").maybeSingle();
    if (error) throw error;
    if (!updated) throw new HttpError(409, "You have already rated this request.");
    await writeSupportEvent(id, actor.userId, "csat", { score: input.score });
    return Response.json({ ok: true });
  } catch (error) {
    return toResponse(error);
  }
}
