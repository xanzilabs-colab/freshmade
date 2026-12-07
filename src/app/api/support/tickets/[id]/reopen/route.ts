import { HttpError, toResponse } from "@/lib/errors";
import { getSettings } from "@/lib/settings";
import { supportActor, supportSettingNumber, writeSupportEvent } from "@/lib/support";
import { supabaseAdmin } from "@/lib/supabase/admin";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await supportActor();
    const { id } = await params;
    const admin = supabaseAdmin();
    const { data: ticket, error } = await admin.from("tickets")
      .select("id,reporter_id,status,resolved_at").eq("id", id).maybeSingle();
    if (error) throw error;
    if (!ticket || ticket.reporter_id !== actor.userId) throw new HttpError(404, "Request not found.");
    if (ticket.status !== "resolved") throw new HttpError(409, "Only a resolved request can be reopened.");
    const days = supportSettingNumber(await getSettings(), "support_reopen_days", 7);
    if (ticket.resolved_at && Date.now() - Date.parse(ticket.resolved_at) > days * 86_400_000) {
      throw new HttpError(409, "The reopen period has ended. Start a new request.");
    }
    const { error: updateError } = await admin.from("tickets").update({ status: "open", resolved_at: null }).eq("id", id).eq("reporter_id", actor.userId);
    if (updateError) throw updateError;
    await writeSupportEvent(id, actor.userId, "reopened");
    return Response.json({ ok: true });
  } catch (error) {
    return toResponse(error);
  }
}
