"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRealtimeRefresh } from "@/lib/realtime/use-realtime-refresh";
import { Loader } from "@/components/ui/loader";

type Role = "customer" | "driver" | "vendor";
type Ticket = {
  id: string;
  number?: number | null;
  order_number?: number | null;
  subject?: string | null;
  title?: string | null;
  category?: string | null;
  category_id?: string | null;
  kind?: string | null;
  status?: string | null;
  priority?: string | null;
  reporter_role?: string | null;
  role?: string | null;
  reporter_name?: string | null;
  reporter?: string | { name?: string | null; full_name?: string | null } | null;
  created_at?: string | null;
  updated_at?: string | null;
  last_message_at?: string | null;
  sla_due_at?: string | null;
  unread_count?: number | null;
  unread?: boolean | number | null;
  has_unread?: boolean | null;
  latest_message?: string | { body?: string | null } | null;
  last_message?: string | { body?: string | null } | null;
};
type FilterCategory = { id: string; name: string };
type FilterChoices = { statuses?: string[]; priorities?: string[]; kinds?: string[]; categories?: FilterCategory[] };
type InboxResponse = { tickets?: Ticket[]; filters?: FilterChoices; openCounts?: Record<string, number>; error?: string };

const roles: { value: Role; label: string }[] = [
  { value: "customer", label: "Customers" },
  { value: "driver", label: "Drivers" },
  { value: "vendor", label: "Vendors" },
];
const standardFilters = {
  status: ["open", "in_progress", "waiting_on_user", "resolved", "closed"],
  priority: ["low", "normal", "high", "urgent"],
  kind: ["general", "order"],
};

function label(value: string) {
  return value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toLocaleUpperCase());
}

function ageLabel(date: string | null | undefined) {
  if (!date) return "Age unavailable";
  const elapsed = Math.max(0, Date.now() - Date.parse(date));
  if (!Number.isFinite(elapsed)) return "Age unavailable";
  const minutes = Math.floor(elapsed / 60_000);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

function slaLabel(date: string) {
  const difference = Date.parse(date) - Date.now();
  const minutes = Math.floor(Math.abs(difference) / 60_000);
  const amount = minutes < 60 ? `${minutes}m` : minutes < 1_440 ? `${Math.floor(minutes / 60)}h` : `${Math.floor(minutes / 1_440)}d`;
  return difference < 0 ? `${amount} overdue` : `in ${amount}`;
}

function displayDate(date: string) {
  return new Date(date).toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg" });
}

function isUnread(ticket: Ticket) {
  return Boolean(ticket.has_unread || ticket.unread || (ticket.unread_count ?? 0) > 0);
}

function personName(ticket: Ticket) {
  if (ticket.reporter_name) return ticket.reporter_name;
  if (typeof ticket.reporter === "string") return ticket.reporter;
  return ticket.reporter?.name || ticket.reporter?.full_name || "Reporter";
}

function preview(ticket: Ticket) {
  const message = ticket.latest_message ?? ticket.last_message;
  return typeof message === "string" ? message : message?.body ?? "";
}

export function AdminSupportInbox() {
  const [role, setRole] = useState<Role>("customer");
  const [status, setStatus] = useState("all");
  const [priority, setPriority] = useState("all");
  const [kind, setKind] = useState("all");
  const [category, setCategory] = useState("all");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [choices, setChoices] = useState<FilterChoices>({});
  const [openCounts, setOpenCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ role });
      if (status !== "all") params.set("status", status);
      if (priority !== "all") params.set("priority", priority);
      if (kind !== "all") params.set("kind", kind);
      if (category !== "all") params.set("categoryId", category);
      if (debouncedSearch) params.set("q", debouncedSearch);
      const response = await fetch(`/api/admin/support?${params}`, { cache: "no-store" });
      const body = await response.json() as InboxResponse;
      if (!response.ok) throw new Error(body.error ?? "Could not load the support inbox.");
      setTickets(body.tickets ?? []);
      setChoices(body.filters ?? {});
      setOpenCounts(body.openCounts ?? {});
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load the support inbox.");
    } finally {
      setLoading(false);
    }
  }, [role, status, priority, kind, category, debouncedSearch]);
  useRealtimeRefresh({ channelName: "admin-support-inbox", table: "tickets", onChange: reload });

  useEffect(() => {
    void reload();
    const timer = window.setInterval(() => void reload(), 60_000);
    return () => window.clearInterval(timer);
  }, [reload]);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [search]);
  const query = new URLSearchParams({ role });
  if (status !== "all") query.set("status", status);
  if (priority !== "all") query.set("priority", priority);
  if (kind !== "all") query.set("kind", kind);
  if (category !== "all") query.set("categoryId", category);
  if (debouncedSearch) query.set("q", debouncedSearch);

  return <section>
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filter tickets by reporter">
        {roles.map((item) => {
          const count = openCounts[item.value];
          return <button key={item.value} type="button" role="tab" aria-selected={role === item.value}
            className={`rounded-xl border px-4 py-2 text-sm font-bold ${role === item.value ? "border-[#439891] bg-[#92DCCF] text-[#2D6762]" : "border-[var(--border)] bg-white text-[var(--text-2)]"}`}
            onClick={() => { setRole(item.value); setCategory("all"); }}>
            {item.label}{typeof count === "number" ? <span className="ml-2 rounded-full bg-white px-2 py-0.5 text-xs">{count}</span> : null}
          </button>;
        })}
      </div>
      <div className="flex flex-wrap gap-2">
        <Link className="btn btn-secondary" href="/admin/support/settings">Support settings</Link>
        <a className="btn btn-secondary" href={`/api/admin/support/export?${query}`}>Download CSV</a>
      </div>
    </div>

    <div className="card mb-5 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5">
      <label className="text-sm font-bold">Search
        <input className="field mt-1" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Reporter, order, ticket…" />
      </label>
      <label className="text-sm font-bold">Status
        <select className="field mt-1" value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="all">All statuses</option>
          {[...new Set([...(choices.statuses ?? []), ...standardFilters.status])].map((value) => <option key={value} value={value}>{label(value)}</option>)}
        </select>
      </label>
      <label className="text-sm font-bold">Priority
        <select className="field mt-1" value={priority} onChange={(event) => setPriority(event.target.value)}>
          <option value="all">All priorities</option>
          {[...new Set([...(choices.priorities ?? []), ...standardFilters.priority])].map((value) => <option key={value} value={value}>{label(value)}</option>)}
        </select>
      </label>
      <label className="text-sm font-bold">Kind
        <select className="field mt-1" value={kind} onChange={(event) => setKind(event.target.value)}>
          <option value="all">All kinds</option>
          {[...new Set([...(choices.kinds ?? []), ...standardFilters.kind])].map((value) => <option key={value} value={value}>{label(value)}</option>)}
        </select>
      </label>
      <label className="text-sm font-bold">Category
        <select className="field mt-1" value={category} onChange={(event) => setCategory(event.target.value)}>
          <option value="all">All categories</option>
          {(choices.categories ?? []).map((value) => <option key={value.id} value={value.id}>{label(value.name)}</option>)}
        </select>
      </label>
    </div>

    {error && <p role="alert" className="mb-4 rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]">{error}</p>}
    {loading ? <div className="card p-5"><Loader size={48} label="Loading support tickets…" className="fm-loader--block" /></div> : tickets.length === 0 ?
      <p className="card p-5 text-[var(--text-2)]">No support tickets match these filters.</p> :
      <div className="space-y-3">{tickets.map((ticket) => {
        const createdAt = ticket.created_at ?? ticket.updated_at;
        const due = ticket.sla_due_at ? Date.parse(ticket.sla_due_at) : NaN;
        const overdue = Number.isFinite(due) && due < Date.now();
        const aged = createdAt ? Date.now() - Date.parse(createdAt) > 24 * 60 * 60 * 1000 : false;
        return <Link key={ticket.id} href={`/admin/support/${encodeURIComponent(ticket.id)}`}
          className="card grid gap-3 p-4 transition hover:-translate-y-px hover:shadow-md sm:grid-cols-[1fr_auto] sm:items-center">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              {isUnread(ticket) && <span aria-label="Unread" title="Unread" className="h-2.5 w-2.5 rounded-full bg-[#439891]" />}
              <h2 className={`truncate ${isUnread(ticket) ? "font-extrabold" : "font-bold"}`}>{ticket.subject || ticket.title || "Support request"}</h2>
              {ticket.status && <span className="rounded-full bg-[var(--bg)] px-2.5 py-1 text-xs font-bold">{label(ticket.status)}</span>}
              {ticket.priority && <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${ticket.priority === "urgent" || ticket.priority === "high" ? "bg-[#fff0ef] text-[#b5363a]" : "bg-[var(--bg)] text-[var(--text-2)]"}`}>{label(ticket.priority)}</span>}
            </div>
            <p className="mt-1 text-sm text-[var(--text-2)]">
              {ticket.number ? `T-${ticket.number} · ` : ""}{personName(ticket)} · {ticket.category ? label(ticket.category) : "Uncategorized"}
              {ticket.kind ? ` · ${label(ticket.kind)}` : ""}{ticket.order_number ? ` · Order #${ticket.order_number}` : ""}
            </p>
            {preview(ticket) && <p className="mt-1 truncate text-sm">{preview(ticket)}</p>}
          </div>
          <div className="flex flex-wrap gap-2 text-xs font-bold sm:justify-end">
            <span className={`rounded-lg px-2.5 py-1.5 ${overdue ? "bg-[#fff0ef] text-[#b5363a]" : aged ? "bg-[#fff7e6] text-[#91620a]" : "bg-[var(--bg)] text-[var(--text-2)]"}`}>
              {ticket.sla_due_at ? `SLA ${slaLabel(ticket.sla_due_at)}` : ageLabel(ticket.last_message_at ?? createdAt)}
            </span>
            {ticket.sla_due_at && !overdue && <span className="self-center text-[var(--muted)]">Due {displayDate(ticket.sla_due_at)}</span>}
          </div>
        </Link>;
      })}</div>}
  </section>;
}
