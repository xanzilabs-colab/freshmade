import { HttpError, toResponse } from "@/lib/errors";
import { getSettings } from "@/lib/settings";
import { markAdminRead, requireSupportAdmin, supportSettingNumber, ticketMessagesWithAttachments } from "@/lib/support";
import { oneRelation } from "@/lib/supabase/relations";
import { supabaseAdmin } from "@/lib/supabase/admin";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireSupportAdmin();
    const { id } = await params;
    const admin = supabaseAdmin();
    const { data: ticket, error } = await admin.from("tickets")
      .select("id,number,kind,reporter_id,reporter_role,category_id,subject,status,priority,order_id,ref_customer_id,ref_vendor_id,ref_driver_id,order_snapshot,contact_phone_e164,assigned_to,opened_by_admin,related_ticket_id,resolution,csat,csat_comment,first_response_at,resolved_at,closed_at,last_activity_at,admin_last_read_at,created_at,support_categories(name)")
      .eq("id", id).maybeSingle();
    if (error) throw error;
    if (!ticket) throw new HttpError(404, "Request not found.");
    await markAdminRead(id);
    const messages = await ticketMessagesWithAttachments(id, true);
    const profileIds = [...new Set([ticket.reporter_id, ticket.ref_customer_id, ticket.ref_driver_id, ticket.assigned_to].filter((value): value is string => Boolean(value)))];
    const [profilesResult, driverProfileResult, vendorResult, orderResult, adminsResult, linkedResult, vendorStatsResult, driverStatsResult] = await Promise.all([
      profileIds.length ? admin.from("profiles").select("id,full_name,phone_e164,role").in("id", profileIds) : Promise.resolve({ data: [], error: null }),
      ticket.ref_driver_id ? admin.from("driver_profiles").select("user_id,display_name,vehicle_type").eq("user_id", ticket.ref_driver_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
      ticket.ref_vendor_id ? admin.from("vendors").select("id,business_name,owner_id,whatsapp_e164").eq("id", ticket.ref_vendor_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
      ticket.order_id ? admin.from("orders").select("id,number,service_number,status,fulfilment,created_at,accepted_at,ready_at,picked_up_at,out_for_delivery_at,delivered_at,total_cents,subtotal_cents,discount_cents,delivery_fee_cents,customer_id,vendor_id,driver_id,group_id").eq("id", ticket.order_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
      admin.from("profiles").select("id,full_name").eq("role", "admin"),
      admin.from("tickets").select("id,number,reporter_role,subject,status,related_ticket_id,opened_by_admin,created_at").or(`related_ticket_id.eq.${id},id.eq.${ticket.related_ticket_id ?? id}`).neq("id", id).order("created_at", { ascending: false }),
      ticket.ref_vendor_id ? admin.from("support_stats_vendor").select("tickets_total,tickets_30d,open_now").eq("vendor_id", ticket.ref_vendor_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
      ticket.ref_driver_id ? admin.from("support_stats_driver").select("tickets_total,tickets_30d,open_now").eq("driver_id", ticket.ref_driver_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
    ]);
    const groupResult = orderResult.data?.group_id
      ? await admin.from("checkout_groups").select("payment_method,payment_status").eq("id", orderResult.data.group_id).maybeSingle()
      : { data: null, error: null };
    for (const result of [profilesResult, driverProfileResult, vendorResult, orderResult, groupResult, adminsResult, linkedResult, vendorStatsResult, driverStatsResult]) {
      if (result.error) throw result.error;
    }
    const profiles = new Map((profilesResult.data ?? []).map((profile) => [profile.id, profile]));
    const category = oneRelation(ticket.support_categories);
    const reporter = profiles.get(ticket.reporter_id);
    const driverProfile = driverProfileResult.data;
    const snapshot = ticket.order_snapshot as Record<string, unknown> | null;
    const snapshotVendor = snapshot?.vendor as { id?: string; name?: string } | undefined;
    const snapshotDriver = snapshot?.driver as { id?: string; first_name?: string } | null | undefined;
    const settings = await getSettings();
    const firstResponseHours = supportSettingNumber(settings, "support_first_response_hours", 24);
    const enrichedSnapshot = snapshot ? {
      ...snapshot,
      vendor_name: snapshotVendor?.name ?? vendorResult.data?.business_name ?? "",
      driver_name: driverProfile?.display_name ?? snapshotDriver?.first_name ?? "",
      total_display: typeof snapshot.total_cents === "number" ? `R ${(snapshot.total_cents / 100).toFixed(2)}` : "",
      created_at: snapshot.placed_at ?? null,
      accepted_at: orderResult.data?.accepted_at ?? snapshot.accepted_at ?? null,
      ready_at: orderResult.data?.ready_at ?? snapshot.ready_at ?? null,
      picked_up_at: orderResult.data?.picked_up_at ?? snapshot.picked_up_at ?? null,
      out_for_delivery_at: orderResult.data?.out_for_delivery_at ?? snapshot.out_for_delivery_at ?? null,
      delivered_at: orderResult.data?.delivered_at ?? snapshot.delivered_at ?? null,
      payment_method: groupResult.data?.payment_method ?? snapshot.payment_method ?? null,
      payment_status: groupResult.data?.payment_status ?? snapshot.payment_status ?? null,
    } : null;
    const messageList = messages.map((message) => ({
      ...message,
      sender_type: message.author_role === "admin" && message.internal ? "admin_internal" : message.author_role,
      sender_name: message.author_role === "admin" ? "Fetcha Support"
        : message.author_role === "system" ? "Fetcha"
          : message.author_id === ticket.reporter_id ? reporter?.full_name ?? "Reporter"
            : message.author_id ? profiles.get(message.author_id)?.full_name ?? null : null,
    }));
    return Response.json({
      ticket: {
        ...ticket,
        category_name: category?.name ?? ticket.subject,
        category: category?.name ?? ticket.subject,
        reporter_name: reporter?.full_name ?? "Unknown reporter",
        reporter: reporter ?? null,
        assigned_admin_id: ticket.assigned_to,
        sla_due_at: ticket.first_response_at ? null : new Date(Date.parse(ticket.created_at) + firstResponseHours * 3_600_000).toISOString(),
      },
      messages: messageList,
      orderSnapshot: enrichedSnapshot,
      order: orderResult.data,
      people: {
        reporter: reporter ?? null,
        customer: ticket.ref_customer_id ? profiles.get(ticket.ref_customer_id) ?? null : null,
        vendor: vendorResult.data ? { ...vendorResult.data, name: vendorResult.data.business_name } : null,
        driver: ticket.ref_driver_id ? { ...profiles.get(ticket.ref_driver_id), display_name: driverProfile?.display_name ?? null } : null,
        vendorStats: vendorStatsResult.data,
        driverStats: driverStatsResult.data,
      },
      admins: adminsResult.data ?? [],
      linkedTickets: linkedResult.data ?? [],
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}
