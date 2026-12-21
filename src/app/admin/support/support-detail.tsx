"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { Loader } from "@/components/ui/loader";
import { formatOrderNumber } from "@/lib/order-number";

type Person = { id?: string; name?: string | null; full_name?: string | null; display_name?: string | null; role?: string | null; phone_e164?: string | null; whatsapp_e164?: string | null };
type SupportTicket = {
  id: string;
  subject?: string | null;
  title?: string | null;
  description?: string | null;
  status?: string | null;
  priority?: string | null;
  category?: string | null;
  kind?: string | null;
  order_id?: string | null;
  ref_vendor_id?: string | null;
  reporter_role?: string | null;
  reporter_name?: string | null;
  reporter?: string | Person | null;
  assigned_admin_id?: string | null;
  assigned_admin?: Person | null;
  created_at?: string | null;
  sla_due_at?: string | null;
  resolution?: string | null;
};
type Message = {
  id?: string;
  body?: string | null;
  content?: string | null;
  internal?: boolean | null;
  is_internal?: boolean | null;
  sender_type?: string | null;
  sender_name?: string | null;
  created_at?: string | null;
  attachments?: { id?: string; fileName: string; mime: string; url: string }[];
};
type OrderSnapshot = Record<string, unknown> | null;
type LinkedTicket = { id: string; subject?: string | null; title?: string | null; status?: string | null };
type DetailResponse = {
  ticket?: SupportTicket;
  messages?: Message[];
  orderSnapshot?: OrderSnapshot;
  order?: { id: string; number: number; service_number?: string | null; status: string; fulfilment: string; total_cents: number } | null;
  people?: { reporter?: Person | null; vendor?: Person | null; driver?: Person | null; customer?: Person | null } | Person[];
  linkedTickets?: LinkedTicket[];
  admins?: Person[];
  error?: string;
};

const statuses = ["open", "in_progress", "waiting_on_user", "resolved", "closed"];
const priorities = ["low", "normal", "high", "urgent"];

function label(value: string) {
  return value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toLocaleUpperCase());
}

function personLabel(person: Person | string | null | undefined) {
  if (typeof person === "string") return person;
  return person?.name || person?.full_name || person?.display_name || "Unknown";
}

function dateLabel(value?: string | null) {
  if (!value) return "—";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? "—" : parsed.toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg" });
}

function snapshotFields(snapshot: OrderSnapshot) {
  if (!snapshot) return [];
  const allowed: [string, string[]][] = [
    ["Order", ["number", "order_number", "id"]],
    ["Status", ["status"]],
    ["Fulfilment", ["fulfilment", "fulfillment", "fulfilment_type"]],
    ["Vendor", ["vendor_name", "vendorName"]],
    ["Customer", ["customer_name", "customerName"]],
    ["Driver", ["driver_name", "driverName"]],
    ["Total", ["total_display", "total"]],
    ["Created", ["created_at"]],
    ["Accepted", ["accepted_at"]],
    ["Ready", ["ready_at"]],
    ["Picked up", ["picked_up_at"]],
    ["Out for delivery", ["out_for_delivery_at"]],
    ["Delivered", ["delivered_at"]],
    ["Payment method", ["payment_method"]],
    ["Payment status", ["payment_status"]],
  ];
  return allowed.flatMap(([labelText, keys]) => {
    const key = keys.find((candidate) => snapshot[candidate] !== undefined && snapshot[candidate] !== null);
    if (!key) return [];
    const value = snapshot[key];
    return [[labelText, typeof value === "string" || typeof value === "number" ? String(value) : "Available"] as [string, string]];
  });
}

export function AdminSupportDetail({ ticketId }: { ticketId: string }) {
  const [ticket, setTicket] = useState<SupportTicket | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [snapshot, setSnapshot] = useState<OrderSnapshot>(null);
  const [order, setOrder] = useState<DetailResponse["order"]>(null);
  const [linkedTickets, setLinkedTickets] = useState<LinkedTicket[]>([]);
  const [admins, setAdmins] = useState<Person[]>([]);
  const [people, setPeople] = useState<DetailResponse["people"] | null>(null);
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState(false);
  const [error, setError] = useState("");
  const [reply, setReply] = useState("");
  const [internal, setInternal] = useState(false);
  const [resolution, setResolution] = useState("");
  const [requestParty, setRequestParty] = useState<"vendor" | "driver" | null>(null);
  const [requestMessage, setRequestMessage] = useState("");

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch(`/api/admin/support/${encodeURIComponent(ticketId)}`, { cache: "no-store" });
      const body = await response.json() as DetailResponse;
      if (!response.ok || !body.ticket) throw new Error(body.error ?? "Could not load this support ticket.");
      setTicket(body.ticket);
      setMessages(body.messages ?? []);
      setSnapshot(body.orderSnapshot ?? null);
      setOrder(body.order ?? null);
      setPeople(body.people ?? null);
      setLinkedTickets(body.linkedTickets ?? []);
      setAdmins(body.admins ?? []);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load this support ticket.");
    } finally {
      setLoading(false);
    }
  }, [ticketId]);

  useEffect(() => { void reload(); }, [reload]);

  async function act(payload: Record<string, unknown>) {
    setActing(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/support/${encodeURIComponent(ticketId)}/actions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not update this ticket.");
      await reload();
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update this ticket.");
      return false;
    } finally {
      setActing(false);
    }
  }

  async function submitReply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = reply.trim();
    if (!body) return;
    if (await act({ action: "reply", body, internal })) setReply("");
  }

  async function submitResolution(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = resolution.trim();
    if (!value) return;
    if (await act({ action: "resolve", resolution: value })) setResolution("");
  }

  async function submitPartyRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = requestMessage.trim();
    if (!requestParty || !message) return;
    if (await act({ action: "request_party", party: requestParty, message })) {
      setRequestMessage("");
      setRequestParty(null);
    }
  }

  function startPartyRequest(party: "vendor" | "driver") {
    setRequestParty(party);
    const orderNumber = order?.number;
    const subject = ticket?.subject || "the reported order issue";
    setRequestMessage(orderNumber
      ? `Fetcha Support is following up on Order #${orderNumber} regarding "${subject}". Please review the order and reply here with your findings.`
      : `Fetcha Support is following up regarding "${subject}". Please reply here with your findings.`);
  }

  if (loading && !ticket) return <div className="card p-5"><Loader size={48} label="Loading support ticket…" className="fm-loader--block" /></div>;
  if (!ticket) return <div><Link className="mb-4 inline-block text-sm font-bold text-[var(--primary-700)]" href="/admin/support">{"<"} Support inbox</Link>{error && <p role="alert" className="card p-5 text-[var(--danger)]">{error}</p>}</div>;

  const reporterRole = ticket.reporter_role ?? (typeof ticket.reporter === "object" ? ticket.reporter?.role : null) ?? "reporter";
  const reporter = people && !Array.isArray(people) ? people.reporter : null;
  const customer = people && !Array.isArray(people) ? people.customer : null;
  const vendor = people && !Array.isArray(people) ? people.vendor : null;
  const driver = people && !Array.isArray(people) ? people.driver : null;
  const assignment = ticket.assigned_admin_id ?? ticket.assigned_admin?.id ?? "";
  const snapshotInfo = snapshotFields(snapshot);

  return <section>
    <Link className="mb-4 inline-block text-sm font-bold text-[var(--primary-700)]" href="/admin/support">{"<"} Support inbox</Link>
    <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
      <div>
        <p className="admin-eyebrow">Support request · {label(reporterRole)}</p>
        <h1 className="text-3xl font-black">{ticket.subject || ticket.title || "Support request"}</h1>
        <p className="mt-1 text-sm text-[var(--text-2)]">From {ticket.reporter_name || personLabel(reporter ?? ticket.reporter)}{reporter?.phone_e164 ? ` · ${reporter.phone_e164}` : ""} · opened {dateLabel(ticket.created_at)}{order ? ` · Order #${formatOrderNumber(order)}` : ""}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {ticket.status && <span className="rounded-full bg-white px-3 py-1.5 text-sm font-bold shadow-sm">{label(ticket.status)}</span>}
        {ticket.priority && <span className="rounded-full bg-[#92DCCF] px-3 py-1.5 text-sm font-bold text-[#2D6762]">{label(ticket.priority)} priority</span>}
      </div>
    </div>

    {error && <p role="alert" className="mb-4 rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]">{error}</p>}

    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="space-y-4">
        {ticket.description && <article className="card p-4"><h2 className="font-bold">Request details</h2><p className="mt-2 whitespace-pre-wrap text-sm">{ticket.description}</p></article>}
        <section className="card p-4" aria-label="Conversation">
          <h2 className="mb-4 text-lg font-extrabold">Conversation</h2>
          {messages.length === 0 ? <p className="text-sm text-[var(--text-2)]">No messages yet.</p> :
            <ol className="space-y-3">{messages.map((message, index) => {
              const isInternal = Boolean(message.internal || message.is_internal || message.sender_type === "admin_internal");
              return <li key={message.id ?? `${message.created_at ?? "message"}-${index}`}
                className={`rounded-xl border p-4 ${isInternal ? "border-[#e8d8a8] bg-[#fff9e9]" : "border-[var(--border)] bg-white"}`}>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-2)]">
                  <strong className="text-sm text-[#172033]">{message.sender_name || label(message.sender_type ?? "participant")}{isInternal ? " · Internal note" : ""}</strong>
                  <time>{dateLabel(message.created_at)}</time>
                </div>
                <p className="mt-2 whitespace-pre-wrap text-sm">{message.body ?? message.content ?? ""}</p>
                {message.attachments?.length ? <ul className="mt-3 flex flex-wrap gap-2">
                  {message.attachments.map((attachment, attachmentIndex) => <li key={attachment.id ?? `${attachment.fileName}-${attachmentIndex}`}>
                    <a className="rounded-lg border border-[var(--border)] px-3 py-2 text-xs font-bold text-[var(--primary-700)] underline" href={attachment.url} target="_blank" rel="noreferrer">
                      {attachment.fileName} · {attachment.mime}
                    </a>
                  </li>)}
                </ul> : null}
              </li>;
            })}</ol>}
        </section>

        <form className="card p-4" onSubmit={(event) => void submitReply(event)}>
          <h2 className="mb-3 text-lg font-extrabold">{internal ? "Add internal note" : "Reply to reporter"}</h2>
          <label className="mb-3 flex items-center gap-2 text-sm font-bold">
            <input type="checkbox" checked={internal} onChange={(event) => setInternal(event.target.checked)} />
            Internal note (not visible to reporter)
          </label>
          <label className="sr-only" htmlFor="support-reply">Message</label>
          <textarea id="support-reply" className="field" rows={4} maxLength={5000} required value={reply} onChange={(event) => setReply(event.target.value)} placeholder={internal ? "Write a note for the support team…" : "Write a helpful response…"} />
          <button className="btn btn-primary mt-3" type="submit" disabled={acting || !reply.trim()}>{acting ? "Sending…" : internal ? "Add internal note" : "Send reply"}</button>
        </form>

        <form className="card p-4" onSubmit={(event) => void submitResolution(event)}>
          <h2 className="font-extrabold">Resolve ticket</h2>
          <label className="mt-3 block text-sm font-bold" htmlFor="support-resolution">Resolution summary</label>
          <textarea id="support-resolution" className="field mt-1" rows={2} maxLength={1000} required value={resolution} onChange={(event) => setResolution(event.target.value)} placeholder="Summarize how this request was resolved" />
          <button className="btn btn-primary mt-3" type="submit" disabled={acting || !resolution.trim()}>Mark resolved</button>
        </form>

        {requestParty && <form className="card p-4" onSubmit={(event) => void submitPartyRequest(event)}>
          <h2 className="font-extrabold">{requestParty === "vendor" ? "Relay this order report to the vendor" : "Request a response from the driver"}</h2>
          <p className="mt-1 text-xs text-[var(--text-2)]">This opens a separate Fetcha Support conversation linked to Order #{order?.number ?? "—"}.</p>
          <label className="mt-3 block text-sm font-bold" htmlFor="support-party-message">Message</label>
          <textarea id="support-party-message" className="field mt-1" rows={3} maxLength={2000} required value={requestMessage} onChange={(event) => setRequestMessage(event.target.value)} />
          <div className="mt-3 flex gap-2">
            <button className="btn btn-primary" type="submit" disabled={acting || !requestMessage.trim()}>Send request</button>
            <button className="btn btn-secondary" type="button" onClick={() => setRequestParty(null)}>Cancel</button>
          </div>
        </form>}
      </div>

      <aside className="space-y-4">
        <section className="card p-4">
          <h2 className="mb-3 font-extrabold">Ticket controls</h2>
          <label className="block text-sm font-bold" htmlFor="support-status">Status</label>
          <select id="support-status" className="field mt-1" value={ticket.status ?? "open"} disabled={acting}
            onChange={(event) => void act({ action: "status", status: event.target.value })}>
            {[...new Set([ticket.status ?? "open", ...statuses])].map((value) => <option key={value} value={value}>{label(value)}</option>)}
          </select>
          <label className="mt-3 block text-sm font-bold" htmlFor="support-priority">Priority</label>
          <select id="support-priority" className="field mt-1" value={ticket.priority ?? "normal"} disabled={acting}
            onChange={(event) => void act({ action: "priority", priority: event.target.value })}>
            {[...new Set([ticket.priority ?? "normal", ...priorities])].map((value) => <option key={value} value={value}>{label(value)}</option>)}
          </select>
          <label className="mt-3 block text-sm font-bold" htmlFor="support-assignee">Assigned admin</label>
          <select id="support-assignee" className="field mt-1" value={assignment} disabled={acting}
            onChange={(event) => void act({ action: "assign", adminId: event.target.value || null })}>
            <option value="">Unassigned</option>
            {admins.map((admin, index) => {
              const adminId = admin.id ?? `admin-${index}`;
              return <option key={adminId} value={admin.id ?? ""}>{personLabel(admin)}</option>;
            })}
          </select>
          {ticket.sla_due_at && <p className="mt-3 text-xs text-[var(--text-2)]">SLA due {dateLabel(ticket.sla_due_at)}</p>}
        </section>

        {order && <section className="card p-4">
          <h2 className="mb-3 font-extrabold">Order and parties</h2>
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between gap-3"><dt className="text-[var(--text-2)]">Order</dt><dd className="font-bold">#{formatOrderNumber(order)}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-[var(--text-2)]">Status</dt><dd className="font-semibold">{label(order.status)}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-[var(--text-2)]">Fulfilment</dt><dd className="font-semibold">{label(order.fulfilment)}</dd></div>
            {customer && <div className="border-t border-[var(--border)] pt-2"><dt className="text-[var(--text-2)]">Customer</dt><dd className="font-semibold">{personLabel(customer)}{customer.phone_e164 ? ` · ${customer.phone_e164}` : ""}</dd></div>}
            {vendor && <div className="border-t border-[var(--border)] pt-2"><dt className="text-[var(--text-2)]">Vendor</dt><dd className="font-semibold">{personLabel(vendor)}{vendor.whatsapp_e164 ? ` · ${vendor.whatsapp_e164}` : ""}</dd></div>}
            {driver && <div className="border-t border-[var(--border)] pt-2"><dt className="text-[var(--text-2)]">Driver</dt><dd className="font-semibold">{personLabel(driver)}{driver.phone_e164 ? ` · ${driver.phone_e164}` : ""}</dd></div>}
          </dl>
        </section>}

        {ticket.kind === "order" && order && <section className="card p-4">
          <h2 className="font-extrabold">Contact order parties</h2>
          <p className="mt-1 text-xs text-[var(--text-2)]">Send a private message about Order #{formatOrderNumber(order)}. The vendor or driver can reply in their support inbox, and their response will appear in the linked ticket here.</p>
          {vendor && <button className="btn btn-secondary mt-3 w-full" type="button" disabled={acting} onClick={() => startPartyRequest("vendor")}>
            Contact vendor · Order #{formatOrderNumber(order)}
          </button>}
          {driver && <button className="btn btn-secondary mt-3 w-full" type="button" disabled={acting} onClick={() => startPartyRequest("driver")}>
            Contact driver · Order #{formatOrderNumber(order)}
          </button>}
        </section>}

        {snapshotInfo.length > 0 && <section className="card p-4">
          <h2 className="mb-3 font-extrabold">Linked order snapshot</h2>
          <dl className="space-y-2 text-sm">{snapshotInfo.map(([key, value]) => <div key={key} className="flex justify-between gap-3 border-b border-[var(--border)] pb-2 last:border-0"><dt className="text-[var(--text-2)]">{key}</dt><dd className="break-all text-right font-semibold">{value}</dd></div>)}</dl>
        </section>}

        {linkedTickets.length > 0 && <section className="card p-4">
          <h2 className="mb-2 font-extrabold">Related tickets</h2>
          <ul className="space-y-2">{linkedTickets.map((linked) => <li key={linked.id}>
            <Link className="text-sm font-bold text-[var(--primary-700)] underline" href={`/admin/support/${encodeURIComponent(linked.id)}`}>{linked.subject || linked.title || `Ticket ${linked.id}`}</Link>
            {linked.status && <span className="ml-2 text-xs text-[var(--text-2)]">{label(linked.status)}</span>}
          </li>)}</ul>
        </section>}
      </aside>
    </div>
  </section>;
}
