"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { zar } from "@/lib/money";
import { Loader } from "@/components/ui/loader";
import { CustomerHeader, CustomerPageBack } from "@/components/customer/customer-header";

type SupportRole = "customer" | "vendor" | "driver";
type Category = { id: string; slug: string; name: string; kind: "general" | "order"; priority: string };
type OrderChoice = {
  id: string;
  number: number;
  status: string;
  fulfilment: string;
  totalCents: number;
  createdAt: string;
  vendorName: string;
  items: { name: string; quantity: number }[];
};
type TicketRow = {
  id: string;
  number: number;
  kind: string;
  subject: string;
  status: string;
  order_number: number | null;
  category_name: string;
  last_activity_at: string;
  unread: boolean;
};
type DriverOrderReport = {
  id: string;
  number: number;
  orderNumber: number | null;
  orderStatus: string | null;
  subject: string;
  status: string;
  priority: string;
  categoryName: string;
  createdAt: string;
  message: string;
};
type UploadedFile = { path: string; fileName: string; mime: string; size: number; preview: string | null };
type TicketMessage = {
  id: string;
  author_id: string | null;
  author_role: string;
  body: string;
  internal: boolean;
  created_at: string;
  attachments: { id: string; fileName: string; mime: string; sizeBytes: number; url: string }[];
};
type TicketDetail = {
  ticket: {
    id: string;
    number: number;
    kind: string;
    subject: string;
    status: string;
    category_name: string;
    order_id: string | null;
    resolution: string | null;
    csat: number | null;
    csat_comment: string | null;
  };
  messages: TicketMessage[];
  orderSnapshot: {
    number: number;
    status: string;
    fulfilment: string;
    total_cents: number;
    vendor: { name: string };
    items: { name: string; qty: number }[];
  } | null;
};

const STATUS: Record<string, string> = {
  open: "Received",
  in_progress: "We're looking into it",
  waiting_on_user: "Waiting for your reply",
  resolved: "Resolved",
  closed: "Closed",
};
const MAX_FILES = 4;
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_TOTAL_BYTES = 15 * 1024 * 1024;
const ALLOWED = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);

function formatTime(value: string) {
  return new Intl.DateTimeFormat("en-ZA", {
    timeZone: "Africa/Johannesburg",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function relativeTime(value: string) {
  const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(value)) / 60_000));
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} hr ago`;
  return new Intl.DateTimeFormat("en-ZA", { timeZone: "Africa/Johannesburg", day: "numeric", month: "short" }).format(new Date(value));
}

function failure(body: { error?: string }, fallback: string) {
  return body.error ?? fallback;
}

async function uploadSupportFile(original: File, current: UploadedFile[]): Promise<UploadedFile> {
  let file = original;
  if (file.type.startsWith("image/") && file.size > 1024 * 1024) {
    const image = await createImageBitmap(file);
    try {
      const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Could not prepare this image.");
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.8));
      if (!blob) throw new Error("Could not compress this image.");
      file = new File([blob], `${original.name.replace(/\.[^.]+$/, "")}.webp`, { type: "image/webp" });
    } finally {
      image.close();
    }
  }
  if (!ALLOWED.has(file.type)) throw new Error("Choose a JPEG, PNG, WebP or PDF file.");
  if (file.size > MAX_FILE_BYTES) throw new Error("Each file must be 5 MB or smaller.");
  if (current.length >= MAX_FILES) throw new Error("You can attach up to 4 files.");
  if (current.reduce((sum, item) => sum + item.size, 0) + file.size > MAX_TOTAL_BYTES) throw new Error("Attachments together must be 15 MB or smaller.");

  const urlResponse = await fetch("/api/support/upload-url", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fileName: file.name, size: file.size, currentCount: current.length }),
  });
  const urlBody = await urlResponse.json() as { path?: string; token?: string; error?: string };
  if (!urlResponse.ok || !urlBody.path || !urlBody.token) throw new Error(failure(urlBody, "Could not start the upload."));
  const { error: uploadError } = await supabaseBrowser().storage.from("support-files").uploadToSignedUrl(urlBody.path, urlBody.token, file, { contentType: file.type });
  if (uploadError) throw new Error(uploadError.message);
  return {
    path: urlBody.path,
    fileName: file.name,
    mime: file.type,
    size: file.size,
    preview: file.type.startsWith("image/") ? URL.createObjectURL(file) : null,
  };
}

export function SupportCenter({ role, basePath }: { role: SupportRole; basePath: string }) {
  const [tickets, setTickets] = useState<TicketRow[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [driverReports, setDriverReports] = useState<DriverOrderReport[]>([]);
  const [driverReportCounts, setDriverReportCounts] = useState({ total: 0, open: 0 });
  const [supportWhatsapp, setSupportWhatsapp] = useState("");
  const [orders, setOrders] = useState<OrderChoice[]>([]);
  const [showOrders, setShowOrders] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [driverReportsLoading, setDriverReportsLoading] = useState(role === "vendor");
  const [driverReportsError, setDriverReportsError] = useState("");

  const loadTickets = useCallback(async () => {
    try {
      const response = await fetch("/api/support/tickets", { cache: "no-store" });
      const body = await response.json() as { tickets?: TicketRow[]; unreadCount?: number; supportWhatsapp?: string; error?: string };
      if (!response.ok) throw new Error(failure(body, "Could not load your requests."));
      setTickets(body.tickets ?? []);
      setUnreadCount(Math.max(0, body.unreadCount ?? 0));
      setSupportWhatsapp(body.supportWhatsapp ?? "");
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load your requests.");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadDriverReports = useCallback(async () => {
    if (role !== "vendor") return;
    setDriverReportsLoading(true);
    try {
      const response = await fetch("/api/vendor/driver-reports", { cache: "no-store" });
      const body = await response.json() as { reports?: DriverOrderReport[]; totalReports?: number; openReports?: number; error?: string };
      if (!response.ok) throw new Error(failure(body, "Could not load driver reports."));
      setDriverReports(body.reports ?? []);
      setDriverReportCounts({ total: body.totalReports ?? 0, open: body.openReports ?? 0 });
      setDriverReportsError("");
    } catch (reason) {
      setDriverReportsError(reason instanceof Error ? reason.message : "Could not load driver reports.");
    } finally {
      setDriverReportsLoading(false);
    }
  }, [role]);

  useEffect(() => { void loadTickets(); void loadDriverReports(); }, [loadDriverReports, loadTickets]);

  async function chooseOrder() {
    setShowOrders(true);
    setError("");
    try {
      const response = await fetch("/api/support/orders", { cache: "no-store" });
      const body = await response.json() as { orders?: OrderChoice[]; error?: string };
      if (!response.ok) throw new Error(failure(body, "Could not load recent orders."));
      setOrders(body.orders ?? []);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load recent orders.");
    }
  }

  const faqs = role === "customer"
    ? [["When will my refund arrive?", "Refund timing depends on your bank and payment provider. Include the order number in your request."], ["My order is late", "Open the order and send us a report so we can follow up with the shop or driver."], ["I need to change my address", "Delivery details cannot be changed after an order is placed. Contact us as soon as possible."]]
    : role === "vendor"
      ? [["When will my payout arrive?", "Payout timing and status are shown in your vendor wallet. Send a request if something looks wrong."], ["A driver has not arrived", "Open the order and report the pickup delay so our team can follow up."], ["How do I update my shop?", "Your profile, hours and location are available from the vendor settings menu."]]
      : [["I cannot claim an order", "Check that you are on duty and that the order is still available on the delivery board."], ["My earnings look wrong", "Choose the affected delivery and report the amount or earnings issue."], ["I have a location problem", "Check location permission for this device, then contact us if the problem continues."]];

  return <>
    {role === "customer" && <CustomerHeader />}
    <main className={`support-page ${role === "customer" ? "cm-account-support-page" : ""}`}>
    {role === "customer"
      ? <CustomerPageBack href="/account" label="Account" />
      : <Link className="support-back" href={role === "vendor" ? "/vendor" : "/driver/account"}>{"<"} Back</Link>}
    <p className="support-kicker">{role === "customer" ? "Customer support" : role === "vendor" ? "Vendor support" : "Driver support"}</p>
    <h1>Help {role === "vendor" ? "and reports" : role === "customer" ? "and complaints" : ""}</h1>
    <div className="support-choice-grid">
      <button className="support-choice-card" type="button" onClick={() => void chooseOrder()}>
        <span aria-hidden="true">🧾</span><strong>Problem with an order</strong><small>Pick an order and tell us what happened.</small>
      </button>
      <Link className="support-choice-card" href={`${basePath}/new`}>
        <span aria-hidden="true">💬</span><strong>Something else</strong><small>Account, payments, app help or feedback.</small>
      </Link>
    </div>
    <section className="support-section">
      <div className="support-section-title">
        <h2>{role === "vendor" ? "Support inbox" : "My requests"}</h2>
        {role === "vendor" && unreadCount > 0 && <span className="support-count-pill">{unreadCount} unread</span>}
        <button type="button" onClick={() => void loadTickets()}>Refresh</button>
      </div>
      {error && <p className="support-error" role="alert">{error}</p>}
      {loading ? <Loader size={64} label="Loading support requests…" className="fm-loader--block" /> : tickets.length ? <div className="support-ticket-list">
        {tickets.map((ticket) => <Link className="support-ticket-row" href={`${basePath}/${ticket.id}`} key={ticket.id}>
          <span className="support-ticket-row-main"><strong>{ticket.category_name}</strong><small>T-{ticket.number}{ticket.order_number ? ` · Order #${ticket.order_number}` : ""} · {relativeTime(ticket.last_activity_at)}</small></span>
          <span className="support-ticket-status">{STATUS[ticket.status] ?? ticket.status}</span>
          {ticket.unread && <i className="support-unread-dot" aria-label="Unread reply" />}
        </Link>)}
      </div> : <div className="support-empty"><span aria-hidden="true">🛟</span><h2>No requests yet</h2><p>If you need help, send a request and we’ll follow up here.</p></div>}
    </section>
    {role === "vendor" && <section className="support-section">
      <div className="support-section-title"><h2>Driver reports about your orders</h2><button type="button" onClick={() => void loadDriverReports()}>Refresh</button></div>
      <p className="support-muted">These are order issues reported by drivers. Customer reports are private to Fetcha Support unless an administrator shares them with you.</p>
      {driverReportsError && <p className="support-error" role="alert">{driverReportsError}</p>}
      {driverReportsLoading ? <Loader size={64} label="Loading driver reports…" className="fm-loader--block" /> : driverReports.length ? <>
        <p className="support-report-count">{driverReportCounts.total} reports · {driverReportCounts.open} open{driverReportCounts.total > driverReports.length ? " · showing the latest 100" : ""}</p>
        <div className="support-driver-report-list">{driverReports.map((report) => <article className="support-driver-report" key={report.id}>
          <div className="support-driver-report-heading">
            <strong>Order #{report.orderNumber ?? "—"} · {report.categoryName}</strong>
            <span className={`support-status-chip status-${report.status}`}>{STATUS[report.status] ?? report.status.replaceAll("_", " ")}</span>
          </div>
          <small>T-{report.number} · {formatTime(report.createdAt)}{report.orderStatus ? ` · Order ${report.orderStatus.replaceAll("_", " ")}` : ""}</small>
          <p>{report.message}</p>
        </article>)}</div>
      </> : <div className="support-empty compact"><p>No driver reports for your orders.</p></div>}
    </section>}
    <section className="support-section">
      <h2>Quick answers</h2>
      <div className="support-faq">{faqs.map(([question, answer]) => <details key={question}><summary>{question}</summary><p>{answer}</p></details>)}</div>
    </section>
    <a className="support-whatsapp-link" href={supportWhatsapp ? `https://wa.me/${supportWhatsapp.replace(/^\+/, "")}` : `${basePath}/new`}>
      {supportWhatsapp ? "Contact Fetcha on WhatsApp" : "Contact support in the app"}
    </a>
    {showOrders && <div className="support-overlay" role="presentation" onClick={() => setShowOrders(false)}>
      <section className="support-order-sheet" role="dialog" aria-modal="true" aria-labelledby="support-order-title" onClick={(event) => event.stopPropagation()}>
        <button className="support-sheet-close" aria-label="Close" type="button" onClick={() => setShowOrders(false)}>×</button>
        <h2 id="support-order-title">Choose an order</h2>
        <p>Order reports are available for recent orders.</p>
        {!orders.length ? <div className="support-empty compact"><p>No recent orders are available to report.</p></div> : orders.map((order) => <Link key={order.id} className="support-order-choice" href={`${basePath}/new?orderId=${order.id}`}>
          <span><strong>{order.vendorName}</strong><small>Order #{order.number} · {formatTime(order.createdAt)}</small></span>
          <span className="support-order-total">{zar(order.totalCents)}</span>
        </Link>)}
      </section>
    </div>}
    </main>
  </>;
}

export function SupportRequestForm({ basePath, orderId }: { basePath: string; orderId?: string }) {
  const router = useRouter();
  const isCustomer = basePath === "/account/help";
  const kind = orderId ? "order" : "general";
  const [categories, setCategories] = useState<Category[]>([]);
  const [order, setOrder] = useState<OrderChoice | null>(null);
  const [categoryId, setCategoryId] = useState("");
  const [message, setMessage] = useState("");
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [uploadingFiles, setUploadingFiles] = useState(false);

  useEffect(() => {
    let active = true;
    const tasks = [
      fetch(`/api/support/categories?kind=${kind}`, { cache: "no-store" }).then(async (response) => {
        const body = await response.json() as { categories?: Category[]; error?: string };
        if (!response.ok) throw new Error(failure(body, "Could not load reasons."));
        if (active) setCategories(body.categories ?? []);
      }),
    ];
    if (orderId) tasks.push(fetch(`/api/support/orders?orderId=${encodeURIComponent(orderId)}`, { cache: "no-store" }).then(async (response) => {
      const body = await response.json() as { order?: OrderChoice; error?: string };
      if (!response.ok) throw new Error(failure(body, "This order is not available for a report."));
      if (active) setOrder(body.order ?? null);
    }));
    Promise.all(tasks).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not load the request form."))
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [kind, orderId]);

  useEffect(() => () => files.forEach((file) => { if (file.preview) URL.revokeObjectURL(file.preview); }), [files]);

  async function addFiles(fileList: FileList | null) {
    if (!fileList?.length || uploadingFiles || sending) return;
    setUploadingFiles(true);
    setError("");
    const next = [...files];
    try {
      for (const file of Array.from(fileList)) {
        try {
          next.push(await uploadSupportFile(file, next));
          setFiles([...next]);
        } catch (reason) {
          setError(reason instanceof Error ? reason.message : "Could not upload this attachment.");
          break;
        }
      }
    } finally {
      setUploadingFiles(false);
    }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!categoryId || message.trim().length < 10) return;
    setSending(true);
    setError("");
    try {
      const response = await fetch("/api/support/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, ...(orderId ? { orderId } : {}), categoryId, message, attachmentPaths: files.map((file) => file.path) }),
      });
      const body = await response.json() as { ticketId?: string; duplicate?: boolean; error?: string };
      if (!response.ok || !body.ticketId) throw new Error(failure(body, "Could not send your request."));
      router.push(`${basePath}/${body.ticketId}?${body.duplicate ? "duplicate=1" : "sent=1"}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not send your request.");
    } finally {
      setSending(false);
    }
  }

  const selectedCategory = categories.find((category) => category.id === categoryId);
  const canSend = Boolean(categoryId) && message.trim().length >= 10 && !sending && !uploadingFiles && !loading;

  return <>
    {isCustomer && <CustomerHeader />}
    <main className={`support-page support-form-page ${isCustomer ? "cm-account-support-page" : ""}`}>
    {isCustomer ? <CustomerPageBack href={basePath} label="Help" /> : <Link className="support-back" href={basePath}>{"<"} Help</Link>}
    <p className="support-kicker">{orderId ? "Order report" : "General support"}</p>
    <h1>{orderId ? "Help with this order" : "How can we help?"}</h1>
    {orderId && <OrderSummary order={order} />}
    {loading && <Loader size={64} label="Loading support options…" className="fm-loader--block" />}
    <form className="support-form" onSubmit={(event) => void submit(event)}>
      <label>What went wrong? *
        <select required value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>
          <option value="">Choose a reason</option>
          {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
        </select>
      </label>
      <label>Tell us more *
        <textarea required minLength={10} maxLength={2000} value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Tell us what happened…" />
        <small className="support-character-count">{message.length} / 2000</small>
      </label>
      <section className="support-attachments">
        <strong>Add photos or a PDF (optional)</strong>
        <p>Up to 4 files, 5 MB each and 15 MB total.</p>
        <div className="support-file-list">
          {files.map((file) => <div className="support-file-tile" key={file.path}>
            {file.preview ? <Image src={file.preview} alt="" fill unoptimized /> : <span aria-hidden="true">📄</span>}
            {!file.preview && <small>{file.fileName}</small>}
            <button type="button" aria-label={`Remove ${file.fileName}`} onClick={() => setFiles((current) => current.filter((entry) => entry.path !== file.path))}>×</button>
          </div>)}
          {files.length < MAX_FILES && <label className="support-file-add" aria-label={uploadingFiles ? "Uploading attachment" : "Add attachment"} aria-busy={uploadingFiles}>+<input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" multiple disabled={uploadingFiles || sending} onChange={(event) => { void addFiles(event.target.files); event.currentTarget.value = ""; }} /></label>}
        </div>
        {uploadingFiles && <Loader size={28} label="Uploading attachment…" />}
      </section>
      {selectedCategory?.priority === "urgent" && <p className="support-safety-note" role="note">Safety concern selected. If you are in immediate danger, call 10111.</p>}
      <p className="support-muted">We’ll reply to your request in the app. You may also receive a WhatsApp update.</p>
      {error && <p className="support-error" role="alert">{error}</p>}
      <button className="support-primary" type="submit" aria-busy={sending} disabled={!canSend}>{sending ? "Sending…" : "Send request"}</button>
    </form>
    </main>
  </>;
}

export function SupportThread({ role, basePath, ticketId }: { role: SupportRole; basePath: string; ticketId: string }) {
  const [detail, setDetail] = useState<TicketDetail | null>(null);
  const [message, setMessage] = useState("");
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploadingFiles, setUploadingFiles] = useState(false);
  const [ratingBusy, setRatingBusy] = useState(false);
  const [success, setSuccess] = useState("");

  const reload = useCallback(async () => {
    try {
      const response = await fetch(`/api/support/tickets/${ticketId}`, { cache: "no-store" });
      const body = await response.json() as TicketDetail & { error?: string };
      if (!response.ok) throw new Error(failure(body, "Could not load this request."));
      setDetail(body);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load this request.");
    }
  }, [ticketId]);

  useEffect(() => {
    void reload();
    const client = supabaseBrowser();
    const channel = client.channel(`support-${ticketId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "ticket_messages", filter: `ticket_id=eq.${ticketId}` }, () => { void reload(); })
      .subscribe();
    return () => { void client.removeChannel(channel); };
  }, [reload, ticketId]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("sent")) setSuccess("Request sent.");
    if (params.get("duplicate")) setSuccess("You already have an open request for this order.");
  }, []);
  useEffect(() => () => files.forEach((file) => { if (file.preview) URL.revokeObjectURL(file.preview); }), [files]);

  async function addFiles(fileList: FileList | null) {
    if (!fileList?.length || uploadingFiles || busy) return;
    setUploadingFiles(true);
    setError("");
    const next = [...files];
    try {
      for (const file of Array.from(fileList)) {
        try {
          next.push(await uploadSupportFile(file, next));
          setFiles([...next]);
        } catch (reason) {
          setError(reason instanceof Error ? reason.message : "Could not upload this attachment.");
          break;
        }
      }
    } finally {
      setUploadingFiles(false);
    }
  }

  async function submitReply(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!message.trim() || uploadingFiles) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/support/tickets/${ticketId}/messages`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, attachmentPaths: files.map((file) => file.path) }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(failure(body, "Could not send your reply."));
      setMessage("");
      setFiles([]);
      setSuccess("Reply sent.");
      await reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not send your reply.");
    } finally {
      setBusy(false);
    }
  }

  async function reopen() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/support/tickets/${ticketId}/reopen`, { method: "POST" });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(failure(body, "Could not reopen this request."));
      await reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not reopen this request.");
    } finally {
      setBusy(false);
    }
  }

  async function rate(score: number) {
    if (ratingBusy || busy) return;
    setRatingBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/support/tickets/${ticketId}/csat`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ score }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(failure(body, "Could not save your rating."));
      await reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save your rating.");
    } finally {
      setRatingBusy(false);
    }
  }

  const orderSnapshot = detail?.orderSnapshot;
  const canReopen = detail?.ticket.status === "resolved";
  const isClosed = detail?.ticket.status === "closed";
  const isResolved = canReopen || isClosed;
  const statusText = detail ? STATUS[detail.ticket.status] ?? detail.ticket.status : "";
  const whatsNew = useMemo(() => detail?.messages ?? [], [detail?.messages]);

  return <>
    {role === "customer" && <CustomerHeader />}
    <main className={`support-page support-thread-page ${role === "customer" ? "cm-account-support-page" : ""}`}>
    {role === "customer" ? <CustomerPageBack href={basePath} label="Help and requests" /> : <Link className="support-back" href={basePath}>{"<"} Help and requests</Link>}
    {!detail && !error && <Loader size={64} label="Loading support request…" className="fm-loader--block" />}
    {error && !detail && <p className="support-error" role="alert">{error}</p>}
    {detail && <>
      <div className="support-thread-heading"><div><p className="support-kicker">T-{detail.ticket.number}</p><h1>{detail.ticket.category_name}</h1></div><span className={`support-status-chip status-${detail.ticket.status}`}>{statusText}</span></div>
      {success && <p className="support-success" role="status">{success}</p>}
      {orderSnapshot && <section className="support-order-summary">
        <strong>Order #{orderSnapshot.number} · {orderSnapshot.vendor.name}</strong>
        <small>{orderSnapshot.items.map((item) => `${item.qty}× ${item.name}`).join(" · ")}</small>
        <span>{orderSnapshot.status.replaceAll("_", " ")} · {zar(orderSnapshot.total_cents)}</span>
      </section>}
      <div className="support-conversation" aria-live="polite">
        {whatsNew.map((item) => <article key={item.id} className={`support-message ${item.author_role === role ? "mine" : item.author_role === "system" ? "system" : "theirs"}`}>
          {item.author_role === "system" ? <p>{item.body}</p> : <div className="support-message-bubble">
            {item.author_role !== role && <strong>{item.author_role === "admin" ? "Fetcha Support" : "Support"}</strong>}
            <p>{item.body}</p>
            {item.attachments.map((file) => file.mime.startsWith("image/")
              ? <a key={file.id} href={file.url} target="_blank" rel="noreferrer"><Image src={file.url} alt={file.fileName} width={120} height={96} unoptimized /></a>
              : <a className="support-message-file" key={file.id} href={file.url} target="_blank" rel="noreferrer">📄 {file.fileName}</a>)}
            <time>{formatTime(item.created_at)}</time>
          </div>}
        </article>)}
      </div>
      {isResolved && <section className="support-resolved-banner">
        <strong>{isClosed ? "This request is closed." : `Resolved${detail.ticket.resolution ? `: ${detail.ticket.resolution}` : "."}`}</strong>
        {canReopen && <button className="support-primary" type="button" aria-busy={busy} disabled={busy || ratingBusy} onClick={() => void reopen()}>{busy ? "Reopening…" : "Reopen request"}</button>}
        {isClosed && <Link className="support-secondary" href={`${basePath}/new`}>Start a new request</Link>}
        {detail.ticket.status === "resolved" && detail.ticket.csat === null && <div className="support-rating"><span>How did we do?</span>{[1, 2, 3, 4, 5].map((score) => <button key={score} type="button" aria-busy={ratingBusy} aria-label={ratingBusy ? "Saving rating" : `Rate ${score} out of 5`} disabled={ratingBusy || busy} onClick={() => void rate(score)}>{ratingBusy ? "…" : "★"}</button>)}</div>}
        {detail.ticket.csat !== null && <p>Thank you for rating your support experience.</p>}
      </section>}
      {!isResolved && <form className="support-compose" onSubmit={(event) => void submitReply(event)}>
        <label className="support-attach-button" aria-label={uploadingFiles ? "Uploading attachment" : "Attach a file"} aria-busy={uploadingFiles}>＋<input type="file" multiple accept="image/jpeg,image/png,image/webp,application/pdf" disabled={busy || uploadingFiles} onChange={(event) => { void addFiles(event.target.files); event.currentTarget.value = ""; }} /></label>
        <textarea value={message} maxLength={2000} onChange={(event) => setMessage(event.target.value)} placeholder="Type a message…" aria-label="Type a message" />
        <button type="submit" aria-busy={busy} disabled={busy || uploadingFiles || !message.trim()} aria-label="Send reply">{busy ? "…" : "➤"}</button>
        {uploadingFiles && <Loader size={24} label="Uploading attachment…" />}
        {files.length > 0 && <div className="support-compose-files">{files.map((file) => <span key={file.path}>{file.fileName}</span>)}</div>}
      </form>}
      {error && <p className="support-error" role="alert">{error}</p>}
    </>}
    </main>
  </>;
}

function OrderSummary({ order }: { order: OrderChoice | null }) {
  if (!order) return <Loader size={32} label="Loading order details…" className="fm-loader--block" />;
  return <section className="support-order-summary">
    <strong>Order #{order.number} · {order.vendorName} · {zar(order.totalCents)}</strong>
    <small>{order.items.slice(0, 3).map((item) => `${item.quantity}× ${item.name}`).join(" · ")}</small>
    <span>{order.status.replaceAll("_", " ")}</span>
  </section>;
}
