import { z } from "zod";
import { toResponse } from "@/lib/errors";
import { requireSupportAdmin } from "@/lib/support";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { oneRelation } from "@/lib/supabase/relations";

const Role = z.enum(["customer", "driver", "vendor"]).optional();
const Status = z.enum(["open", "in_progress", "waiting_on_user", "resolved", "closed"]).optional();
const Priority = z.enum(["low", "normal", "high", "urgent"]).optional();
const Kind = z.enum(["general", "order"]).optional();

function csvCell(value: unknown) {
  const raw = value === null || value === undefined ? "" : String(value);
  const text = /^[\s]*[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return `"${text.replaceAll('"', '""')}"`;
}

export async function GET(request: Request) {
  try {
    await requireSupportAdmin();
    const params = new URL(request.url).searchParams;
    const roleValue = params.get("role");
    const statusValue = params.get("status");
    const role = roleValue ? Role.parse(roleValue) : undefined;
    const status = statusValue ? Status.parse(statusValue) : undefined;
    const priority = params.get("priority") ? Priority.parse(params.get("priority")) : undefined;
    const kind = params.get("kind") ? Kind.parse(params.get("kind")) : undefined;
    const categoryId = params.get("categoryId") ? z.string().uuid().parse(params.get("categoryId")) : undefined;
    const search = (params.get("q") ?? "").trim().slice(0, 100).toLowerCase();
    const admin = supabaseAdmin();
    let query = admin.from("tickets")
      .select("id,number,reporter_id,reporter_role,subject,status,priority,kind,order_id,order_snapshot,first_response_at,resolved_at,created_at,csat,support_categories(name)")
      .order("created_at", { ascending: false }).limit(10000);
    if (role) query = query.eq("reporter_role", role);
    if (status) query = query.eq("status", status);
    if (priority) query = query.eq("priority", priority);
    if (kind) query = query.eq("kind", kind);
    if (categoryId) query = query.eq("category_id", categoryId);
    const { data: tickets, error } = await query;
    if (error) throw error;
    const profileIds = [...new Set((tickets ?? []).map((ticket) => ticket.reporter_id))];
    const { data: profiles, error: profileError } = profileIds.length
      ? await admin.from("profiles").select("id,full_name,phone_e164").in("id", profileIds)
      : { data: [], error: null };
    if (profileError) throw profileError;
    const profileById = new Map((profiles ?? []).map((profile) => [profile.id, profile]));
    const header = ["ticket_number", "created_at", "reporter_role", "reporter", "reporter_phone", "category", "status", "priority", "kind", "order_number", "vendor", "driver", "first_response_hours", "resolution_hours", "csat"];
    const rows = (tickets ?? []).map((ticket) => {
      const category = oneRelation(ticket.support_categories);
      const snapshot = ticket.order_snapshot as { number?: number; vendor?: { name?: string }; driver?: { first_name?: string } } | null;
      const responseHours = ticket.first_response_at
        ? (Date.parse(ticket.first_response_at) - Date.parse(ticket.created_at)) / 3_600_000
        : "";
      const resolutionHours = ticket.resolved_at
        ? (Date.parse(ticket.resolved_at) - Date.parse(ticket.created_at)) / 3_600_000
        : "";
      return [
        `T-${ticket.number}`, ticket.created_at, ticket.reporter_role, profileById.get(ticket.reporter_id)?.full_name ?? "",
        profileById.get(ticket.reporter_id)?.phone_e164 ?? "",
        category?.name ?? ticket.subject, ticket.status, ticket.priority, ticket.kind, snapshot?.number ?? "",
        snapshot?.vendor?.name ?? "", snapshot?.driver?.first_name ?? "", responseHours, resolutionHours, ticket.csat ?? "",
      ].map(csvCell).join(",");
    }).filter((row, index) => !search || [
      `t-${tickets?.[index]?.number}`, String(tickets?.[index]?.number),
      profileById.get(tickets?.[index]?.reporter_id ?? "")?.full_name ?? "",
      profileById.get(tickets?.[index]?.reporter_id ?? "")?.phone_e164 ?? "",
      tickets?.[index]?.subject ?? "", row,
    ].some((value) => value.toLowerCase().includes(search)));
    const content = [header.map(csvCell).join(","), ...rows].join("\r\n");
    return new Response(content, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="freshmade-support-${new Date().toISOString().slice(0, 10)}.csv"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    return toResponse(error);
  }
}
