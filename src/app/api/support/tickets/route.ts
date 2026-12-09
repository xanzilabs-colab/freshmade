import { toResponse } from "@/lib/errors";
import { getSettings } from "@/lib/settings";
import { createTicket, supportActor } from "@/lib/support";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { oneRelation } from "@/lib/supabase/relations";

export async function GET() {
  try {
    const actor = await supportActor();
    const admin = supabaseAdmin();
    const { data: tickets, error } = await admin.from("tickets")
      .select("id,number,kind,subject,status,priority,order_id,order_snapshot,created_at,last_activity_at,reporter_last_read_at,support_categories(name)")
      .eq("reporter_id", actor.userId).order("last_activity_at", { ascending: false }).limit(100);
    if (error) throw error;
    const ids = (tickets ?? []).map((ticket) => ticket.id);
    const { data: messages, error: messagesError } = ids.length
      ? await admin.from("ticket_messages").select("ticket_id,author_role,created_at").eq("internal", false).in("ticket_id", ids).order("created_at", { ascending: false })
      : { data: [], error: null };
    if (messagesError) throw messagesError;
    const { data: unreadCountResult, error: unreadCountError } = await admin.rpc("support_unread_ticket_count", { p_reporter_id: actor.userId });
    if (unreadCountError) throw unreadCountError;
    const unreadCount = Number(unreadCountResult);
    if (!Number.isSafeInteger(unreadCount) || unreadCount < 0) throw new Error("Support notification count returned an invalid response.");
    const settings = await getSettings();
    const lastMessage = new Map<string, { author_role: string; created_at: string }>();
    for (const message of messages ?? []) if (!lastMessage.has(message.ticket_id)) lastMessage.set(message.ticket_id, message);
    return Response.json({
      tickets: (tickets ?? []).map((ticket) => {
        const latest = lastMessage.get(ticket.id);
        const category = oneRelation(ticket.support_categories);
        const orderSnapshot = ticket.order_snapshot as { number?: number } | null;
        return {
          ...ticket,
          category_name: category?.name ?? ticket.subject,
          order_number: orderSnapshot?.number ?? null,
          unread: Boolean(latest && latest.author_role === "admin"
            && (!ticket.reporter_last_read_at || latest.created_at > ticket.reporter_last_read_at)),
        };
      }),
      unreadCount,
      supportWhatsapp: typeof settings.support_whatsapp_e164 === "string" ? settings.support_whatsapp_e164 : "",
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const actor = await supportActor();
    const result = await createTicket(actor, await request.json());
    return Response.json(result, { status: result.duplicate ? 200 : 201 });
  } catch (error) {
    return toResponse(error);
  }
}
