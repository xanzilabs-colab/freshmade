import { z } from "zod";
import { toResponse } from "@/lib/errors";
import { getSettings } from "@/lib/settings";
import { requireSupportAdmin, supportSettingNumber } from "@/lib/support";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { oneRelation } from "@/lib/supabase/relations";

const Role = z.enum(["customer", "driver", "vendor"]);
const Status = z.enum(["open", "in_progress", "waiting_on_user", "resolved", "closed", "all"]);
const Priority = z.enum(["low", "normal", "high", "urgent", "all"]);
const Kind = z.enum(["general", "order", "all"]);

export async function GET(request: Request) {
  try {
    await requireSupportAdmin();
    const params = new URL(request.url).searchParams;
    const role = Role.parse(params.get("role") ?? "customer");
    const status = Status.parse(params.get("status") ?? "all");
    const priority = Priority.parse(params.get("priority") ?? "all");
    const kind = Kind.parse(params.get("kind") ?? "all");
    const categoryId = params.get("categoryId");
    const search = (params.get("q") ?? "").trim().slice(0, 100).toLowerCase();
    const admin = supabaseAdmin();
    let query = admin.from("tickets")
      .select("id,number,kind,reporter_id,reporter_role,category_id,subject,status,priority,order_id,order_snapshot,contact_phone_e164,first_response_at,last_activity_at,admin_last_read_at,created_at,assigned_to,support_categories(name)")
      .eq("reporter_role", role).order("created_at", { ascending: false }).limit(500);
    if (status !== "all") query = query.eq("status", status);
    if (priority !== "all") query = query.eq("priority", priority);
    if (kind !== "all") query = query.eq("kind", kind);
    if (categoryId) query = query.eq("category_id", z.string().uuid().parse(categoryId));
    const { data: rows, error } = await query;
    if (error) throw error;

    const ids = (rows ?? []).map((row) => row.id);
    const reporterIds = [...new Set((rows ?? []).map((row) => row.reporter_id))];
    const { data: profiles, error: profileError } = reporterIds.length
      ? await admin.from("profiles").select("id,full_name,phone_e164").in("id", reporterIds)
      : { data: [], error: null };
    if (profileError) throw profileError;
    const { data: messages, error: messageError } = ids.length
      ? await admin.from("ticket_messages").select("ticket_id,author_role,created_at,body")
        .in("ticket_id", ids).in("author_role", ["customer", "vendor", "driver"]).order("created_at", { ascending: false })
      : { data: [], error: null };
    if (messageError) throw messageError;
    const latestReporterMessage = new Map<string, { created_at: string; body: string }>();
    for (const message of messages ?? []) if (!latestReporterMessage.has(message.ticket_id)) latestReporterMessage.set(message.ticket_id, message);
    const profileById = new Map((profiles ?? []).map((profile) => [profile.id, profile]));
    let tickets = (rows ?? []).map((row) => {
      const profile = profileById.get(row.reporter_id);
      const category = oneRelation(row.support_categories);
      const snapshot = row.order_snapshot as { number?: number; vendor?: { name?: string }; driver?: { first_name?: string } } | null;
      const lastReporterMessage = latestReporterMessage.get(row.id);
      return {
        ...row,
        category_name: category?.name ?? row.subject,
        category: category?.name ?? row.subject,
        reporter_name: profile?.full_name ?? "Unknown reporter",
        reporter_phone: row.contact_phone_e164 ?? profile?.phone_e164 ?? null,
        order_number: snapshot?.number ?? null,
        vendor_name: snapshot?.vendor?.name ?? null,
        driver_name: snapshot?.driver?.first_name ?? null,
        latest_message: lastReporterMessage?.body ?? "",
        last_message_at: lastReporterMessage?.created_at ?? row.last_activity_at,
        unread: Boolean(lastReporterMessage && (!row.admin_last_read_at || lastReporterMessage.created_at > row.admin_last_read_at)),
      };
    });
    if (search) tickets = tickets.filter((ticket) => [
      `t-${ticket.number}`, String(ticket.number), ticket.reporter_name, ticket.reporter_phone ?? "",
      ticket.order_number ? `#${ticket.order_number}` : "", ticket.vendor_name ?? "", ticket.subject,
    ].some((value) => value.toLowerCase().includes(search)));
    const priorityOrder: Record<string, number> = { urgent: 0, high: 1, normal: 2, low: 3 };
    tickets.sort((a, b) => priorityOrder[a.priority] - priorityOrder[b.priority]
      || Number(b.unread) - Number(a.unread)
      || a.created_at.localeCompare(b.created_at));

    const openCounts: Record<string, number> = {};
    for (const roleName of ["customer", "driver", "vendor"] as const) {
      const { count, error: countError } = await admin.from("tickets").select("id", { count: "exact", head: true })
        .eq("reporter_role", roleName).in("status", ["open", "in_progress", "waiting_on_user"]);
      if (countError) throw countError;
      openCounts[roleName] = count ?? 0;
    }
    const { data: categories, error: categoryError } = await admin.from("support_categories")
      .select("id,name,roles,kind,priority,sort_order,is_active").eq("is_active", true).order("sort_order");
    if (categoryError) throw categoryError;
    const settings = await getSettings();
    const firstResponseHours = supportSettingNumber(settings, "support_first_response_hours", 24);
    tickets = tickets.map((ticket) => ({
      ...ticket,
      sla_due_at: ticket.first_response_at ? null : new Date(Date.parse(ticket.created_at) + firstResponseHours * 3_600_000).toISOString(),
    }));
    return Response.json({
      tickets,
      openCounts,
      filters: {
        statuses: ["open", "in_progress", "waiting_on_user", "resolved", "closed"],
        priorities: ["low", "normal", "high", "urgent"],
        kinds: ["general", "order"],
        categories: (categories ?? [])
          .filter((category) => category.roles.includes(role))
          .map((category) => ({ id: category.id, name: category.name })),
      },
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}
