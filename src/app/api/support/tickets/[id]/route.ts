import { HttpError, toResponse } from "@/lib/errors";
import { markReporterRead, supportActor, ticketMessagesWithAttachments } from "@/lib/support";
import { oneRelation } from "@/lib/supabase/relations";
import { supabaseAdmin } from "@/lib/supabase/admin";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await supportActor();
    const { id } = await params;
    const { data: ticket, error } = await supabaseAdmin().from("tickets")
      .select("id,number,kind,subject,status,priority,order_id,order_snapshot,resolution,csat,csat_comment,created_at,last_activity_at,reporter_last_read_at,reporter_id,support_categories(name)")
      .eq("id", id).maybeSingle();
    if (error) throw error;
    if (!ticket || ticket.reporter_id !== actor.userId) {
      throw new HttpError(404, "Request not found.");
    }
    await markReporterRead(id, actor.userId);
    const messages = await ticketMessagesWithAttachments(id, false);
    const category = oneRelation(ticket.support_categories);
    return Response.json({
      ticket: { ...ticket, category_name: category?.name ?? ticket.subject },
      messages,
      orderSnapshot: ticket.order_snapshot,
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}
