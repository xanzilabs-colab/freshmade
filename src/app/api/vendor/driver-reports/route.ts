import { requireVendor } from "@/lib/auth";
import { toResponse } from "@/lib/errors";
import { oneRelation } from "@/lib/supabase/relations";
import { supabaseAdmin } from "@/lib/supabase/admin";

export async function GET() {
  try {
    const { vendor } = await requireVendor();
    const admin = supabaseAdmin();
    const [{ data: tickets, error, count }, { count: openCount, error: openCountError }] = await Promise.all([
      admin.from("tickets")
        .select("id,number,order_id,subject,status,priority,created_at,support_categories(name),orders(number,status)", { count: "exact" })
        .eq("ref_vendor_id", vendor.id)
        .eq("reporter_role", "driver")
        .eq("kind", "order")
        .eq("opened_by_admin", false)
        .order("created_at", { ascending: false })
        .limit(100),
      admin.from("tickets").select("id", { count: "exact", head: true })
        .eq("ref_vendor_id", vendor.id)
        .eq("reporter_role", "driver")
        .eq("kind", "order")
        .eq("opened_by_admin", false)
        .in("status", ["open", "in_progress", "waiting_on_user"]),
    ]);
    if (error) throw error;
    if (openCountError) throw openCountError;

    const ticketIds = (tickets ?? []).map((ticket) => ticket.id);
    const { data: messages, error: messageError } = ticketIds.length
      ? await admin.from("ticket_messages").select("ticket_id,body").in("ticket_id", ticketIds)
        .eq("author_role", "driver").eq("internal", false).order("created_at", { ascending: true })
      : { data: [], error: null };
    if (messageError) throw messageError;

    const firstMessage = new Map<string, string>();
    for (const message of messages ?? []) {
      if (!firstMessage.has(message.ticket_id)) firstMessage.set(message.ticket_id, message.body);
    }
    const reports = (tickets ?? []).map((ticket) => {
      const order = oneRelation(ticket.orders);
      const category = oneRelation(ticket.support_categories);
      return {
        id: ticket.id,
        number: ticket.number,
        orderNumber: order?.number ?? null,
        orderStatus: order?.status ?? null,
        subject: ticket.subject,
        status: ticket.status,
        priority: ticket.priority,
        categoryName: category?.name ?? ticket.subject,
        createdAt: ticket.created_at,
        message: firstMessage.get(ticket.id) ?? "",
      };
    });
    return Response.json({ reports, totalReports: count ?? 0, openReports: openCount ?? 0 }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}
