"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { zar } from "@/lib/money";
import { Loader } from "@/components/ui/loader";
import { CustomerHeader } from "../customer/customer-header";
import { AccountBack, Icon, NavRow, Sheet } from "../customer/account-ui";
import type { IconName } from "../customer/account-ui";

const BASE = "/account/help";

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
const FAQS = [
  ["When will my refund arrive?", "Refund timing depends on your bank and payment provider. Include the order number in your request."],
  ["My order is late", "Open the order and send us a report so we can follow up with the shop or driver."],
  ["I need to change my address", "Delivery details cannot be changed after an order is placed. Contact us as soon as possible."],
];
const TOPICS: [IconName, string][] = [
  ["wallet", "Wallet and payments"],
  ["bike", "Delivery and riders"],
  ["box", "Parcels"],
  ["user", "Account and sign-in"],
];

function formatTime(value: string) {
  return new Intl.DateTimeFormat("en-ZA", { timeZone: "Africa/Johannesburg", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(value));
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

/* ------------------------------------------------------------------ */
/* Help and complaints (list)                                         */
/* ------------------------------------------------------------------ */
export function CustomerSupportCenter() {
  const [tickets, setTickets] = useState<TicketRow[]>([]);
  const [supportWhatsapp, setSupportWhatsapp] = useState("");
  const [orders, setOrders] = useState<OrderChoice[]>([]);
  const [showOrders, setShowOrders] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadTickets = useCallback(async () => {
    try {
      const response = await fetch("/api/support/tickets", { cache: "no-store" });
      const body = await response.json() as { tickets?: TicketRow[]; supportWhatsapp?: string; error?: string };
      if (!response.ok) throw new Error(failure(body, "Could not load your requests."));
      setTickets(body.tickets ?? []);
      setSupportWhatsapp(body.supportWhatsapp ?? "");
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load your requests.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadTickets(); }, [loadTickets]);

  async function chooseOrder() {
    setShowNew(false);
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

  const isOpen = (ticket: TicketRow) => ticket.status !== "resolved" && ticket.status !== "closed";
  const openTickets = tickets.filter(isOpen);
  const pastTickets = tickets.filter((ticket) => !isOpen(ticket));

  const ticketRow = (ticket: TicketRow) => <NavRow
    key={ticket.id}
    href={`${BASE}/${ticket.id}`}
    icon="chat"
    title={ticket.category_name}
    sub={`T-${ticket.number}${ticket.order_number ? ` · Order #${ticket.order_number}` : ""} · ${relativeTime(ticket.last_activity_at)}`}
    right={<span className="ar-pill">{STATUS[ticket.status] ?? ticket.status}</span>}
    dot={ticket.unread}
    dotLabel="Unread reply"
  />;

  return <div className="customer-app ar">
    <CustomerHeader />
    <main className="ar-page">
      <AccountBack />
      <h1>Help and complaints</h1>
      <p className="ar-sub">We usually reply within 24 hours.</p>
      <button type="button" className="ar-btn full" style={{ margin: "16px 0 4px" }} onClick={() => setShowNew(true)}><Icon name="plus" size={18} /> New request</button>
      {error && <p className="ar-msg err" role="alert">{error}</p>}

      <h2>Open</h2>
      <div className="ar-grp">
        {loading ? <div className="ar-empty" style={{ padding: 22 }}><Loader size={48} label="Loading support requests…" className="fm-loader--block" /></div>
          : openTickets.length ? openTickets.map(ticketRow)
            : <div className="ar-empty" style={{ padding: 22 }}>No open requests.</div>}
      </div>

      <h2>Topics</h2>
      <div className="ar-grp">
        <button type="button" className="ar-row" onClick={() => void chooseOrder()}>
          <span className="ar-ic"><Icon name="receipt" size={19} /></span>
          <span className="ar-tx"><b>Order issues</b></span>
          <span className="ar-ch"><Icon name="chev" size={18} /></span>
        </button>
        {TOPICS.map(([icon, label]) => <NavRow key={label} href={`${BASE}/new`} icon={icon} title={label} />)}
        <a className="ar-row" href={supportWhatsapp ? `https://wa.me/${supportWhatsapp.replace(/^\+/, "")}` : `${BASE}/new`}>
          <span className="ar-ic"><Icon name="chat" size={19} /></span>
          <span className="ar-tx"><b>{supportWhatsapp ? "Contact Fetcha on WhatsApp" : "Contact support in the app"}</b></span>
          <span className="ar-ch"><Icon name="chev" size={18} /></span>
        </a>
      </div>

      <h2>Past requests</h2>
      <div className="ar-grp">
        {pastTickets.length ? pastTickets.map(ticketRow) : <div className="ar-empty" style={{ padding: 22 }}>Nothing here yet.</div>}
      </div>

      <h2>Quick answers</h2>
      <div className="ar-grp ar-faq">
        {FAQS.map(([question, answer]) => <details key={question}><summary>{question}</summary><p>{answer}</p></details>)}
      </div>
    </main>

    <Sheet open={showNew} onClose={() => setShowNew(false)} label="New request">
      <h3>New request</h3>
      <p className="ar-sub" style={{ margin: "0 0 12px" }}>What do you need help with?</p>
      <div className="ar-grp">
        <button type="button" className="ar-row" onClick={() => void chooseOrder()}>
          <span className="ar-tx"><b>Order issue</b></span><span className="ar-ch"><Icon name="chev" size={18} /></span>
        </button>
        {["Wallet or payment", "Delivery or rider", "Parcel", "Something else"].map((label) =>
          <Link key={label} className="ar-row" href={`${BASE}/new`}><span className="ar-tx"><b>{label}</b></span><span className="ar-ch"><Icon name="chev" size={18} /></span></Link>)}
      </div>
    </Sheet>

    <Sheet open={showOrders} onClose={() => setShowOrders(false)} label="Choose an order">
      <h3>Choose an order</h3>
      <p className="ar-sub" style={{ margin: "0 0 12px" }}>Order reports are available for recent orders.</p>
      <div className="ar-grp">
        {!orders.length
          ? <div className="ar-empty" style={{ padding: 22 }}>No recent orders are available to report.</div>
          : orders.map((order) => <Link key={order.id} className="ar-row" href={`${BASE}/new?orderId=${order.id}`}>
            <span className="ar-ic"><Icon name="receipt" size={18} /></span>
            <span className="ar-tx"><b>{order.vendorName}</b><small>Order #{order.number} · {formatTime(order.createdAt)}</small></span>
            <span className="ar-amt">{zar(order.totalCents)}</span>
          </Link>)}
      </div>
    </Sheet>
  </div>;
}

/* ------------------------------------------------------------------ */
/* New request form                                                    */
/* ------------------------------------------------------------------ */
export function CustomerSupportForm({ orderId }: { orderId?: string }) {
  const router = useRouter();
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
      router.push(`${BASE}/${body.ticketId}?${body.duplicate ? "duplicate=1" : "sent=1"}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not send your request.");
    } finally {
      setSending(false);
    }
  }

  const selectedCategory = categories.find((category) => category.id === categoryId);
  const canSend = Boolean(categoryId) && message.trim().length >= 10 && !sending && !uploadingFiles && !loading;

  return <div className="customer-app ar">
    <CustomerHeader />
    <main className="ar-page">
      <AccountBack href={BASE} label="Help" />
      <div className="ar-kicker">{orderId ? "Order report" : "General support"}</div>
      <h1>{orderId ? "Help with this order" : "How can we help?"}</h1>

      {orderId && <div className="ar-grp" style={{ marginTop: 16 }}>
        {order
          ? <div className="ar-row">
            <span className="ar-ic"><Icon name="receipt" size={18} /></span>
            <span className="ar-tx"><b>Order #{order.number} · {order.vendorName} · {zar(order.totalCents)}</b><small>{order.items.slice(0, 3).map((item) => `${item.quantity}× ${item.name}`).join(" · ")} · {order.status.replaceAll("_", " ")}</small></span>
          </div>
          : <div className="ar-empty" style={{ padding: 18 }}><Loader size={32} label="Loading order details…" className="fm-loader--block" /></div>}
      </div>}
      {loading && !orderId && <Loader size={48} label="Loading support options…" className="fm-loader--block" />}

      <form id="ar-support-form" onSubmit={(event) => void submit(event)}>
        <h2>What went wrong?</h2>
        <div className="ar-grp">
          <label className="ar-fld"><small>Reason</small>
            <select required value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>
              <option value="">Choose a reason</option>
              {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
            </select>
          </label>
          <label className="ar-fld"><small>Tell us more</small>
            <textarea required minLength={10} maxLength={2000} rows={4} value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Tell us what happened…" />
            <span className="ar-count">{message.length} / 2000</span>
          </label>
        </div>

        <h2>Photos or a PDF (optional)</h2>
        <p className="ar-sub" style={{ margin: "0 4px", fontSize: 13 }}>Up to 4 files, 5 MB each and 15 MB total.</p>
        <div className="ar-tiles">
          {files.map((file) => <div className="ar-tile" key={file.path}>
            {file.preview ? <Image src={file.preview} alt="" fill unoptimized /> : <span>{file.fileName}</span>}
            <button type="button" aria-label={`Remove ${file.fileName}`} onClick={() => setFiles((current) => current.filter((entry) => entry.path !== file.path))}>×</button>
          </div>)}
          {files.length < MAX_FILES && <label className="ar-tile add" aria-label={uploadingFiles ? "Uploading attachment" : "Add attachment"} aria-busy={uploadingFiles}>+
            <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" multiple disabled={uploadingFiles || sending} onChange={(event) => { void addFiles(event.target.files); event.currentTarget.value = ""; }} />
          </label>}
        </div>
        {uploadingFiles && <Loader size={28} label="Uploading attachment…" />}

        {selectedCategory?.priority === "urgent" && <p className="ar-note warn" role="note">Safety concern selected. If you are in immediate danger, call 10111.</p>}
        <p className="ar-fine">We’ll reply to your request in the app. You may also receive a WhatsApp update.</p>
        {error && <p className="ar-msg err" role="alert">{error}</p>}
      </form>

      <div className="ar-stick">
        <button className="ar-btn full" type="submit" form="ar-support-form" aria-busy={sending} disabled={!canSend}>{sending ? "Sending…" : "Send request"}</button>
      </div>
    </main>
  </div>;
}

/* ------------------------------------------------------------------ */
/* Request thread                                                      */
/* ------------------------------------------------------------------ */
export function CustomerSupportThread({ ticketId }: { ticketId: string }) {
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

  return <div className="customer-app ar">
    <CustomerHeader />
    <main className="ar-page">
      <AccountBack href={BASE} label="Help" />
      {!detail && !error && <Loader size={64} label="Loading support request…" className="fm-loader--block" />}
      {error && !detail && <p className="ar-msg err" role="alert">{error}</p>}
      {detail && <>
        <div className="ar-thead">
          <div><div className="ar-kicker">T-{detail.ticket.number}</div><h1>{detail.ticket.category_name}</h1></div>
          <span className="ar-pill" style={{ marginTop: 4 }}>{statusText}</span>
        </div>
        {success && <p className="ar-msg ok" role="status">{success}</p>}
        {orderSnapshot && <div className="ar-grp" style={{ marginTop: 16 }}>
          <div className="ar-row">
            <span className="ar-ic"><Icon name="receipt" size={18} /></span>
            <span className="ar-tx">
              <b>Order #{orderSnapshot.number} · {orderSnapshot.vendor.name}</b>
              <small>{orderSnapshot.items.map((item) => `${item.qty}× ${item.name}`).join(" · ")} · {orderSnapshot.status.replaceAll("_", " ")} · {zar(orderSnapshot.total_cents)}</small>
            </span>
          </div>
        </div>}

        <div className="ar-thread" aria-live="polite">
          {detail.messages.map((item) => item.author_role === "system"
            ? <div key={item.id} className="ar-msgb s">{item.body}</div>
            : <div key={item.id} className={`ar-msgb ${item.author_role === "customer" ? "" : "t"}`}>
              {item.author_role !== "customer" && <strong>{item.author_role === "admin" ? "Fetcha Support" : "Support"}</strong>}
              {item.body}
              {item.attachments.map((file) => file.mime.startsWith("image/")
                ? <a key={file.id} href={file.url} target="_blank" rel="noreferrer"><Image src={file.url} alt={file.fileName} width={150} height={120} unoptimized /></a>
                : <a key={file.id} href={file.url} target="_blank" rel="noreferrer">{file.fileName}</a>)}
              <small>{formatTime(item.created_at)}</small>
            </div>)}
        </div>

        {isResolved && <section className="ar-resolved">
          <strong>{isClosed ? "This request is closed." : `Resolved${detail.ticket.resolution ? `: ${detail.ticket.resolution}` : "."}`}</strong>
          {canReopen && <button className="ar-btn" type="button" aria-busy={busy} disabled={busy || ratingBusy} onClick={() => void reopen()}>{busy ? "Reopening…" : "Reopen request"}</button>}
          {isClosed && <Link className="ar-btn soft" href={`${BASE}/new`}>Start a new request</Link>}
          {detail.ticket.status === "resolved" && detail.ticket.csat === null && <div className="ar-stars"><span>How did we do?</span>
            {[1, 2, 3, 4, 5].map((score) => <button key={score} type="button" aria-busy={ratingBusy} aria-label={ratingBusy ? "Saving rating" : `Rate ${score} out of 5`} disabled={ratingBusy || busy} onClick={() => void rate(score)}>{ratingBusy ? "…" : "★"}</button>)}
          </div>}
          {detail.ticket.csat !== null && <p className="ar-sub" style={{ margin: 0 }}>Thank you for rating your support experience.</p>}
        </section>}

        {!isResolved && <form className="ar-compose" onSubmit={(event) => void submitReply(event)}>
          <label className="ar-attach" aria-label={uploadingFiles ? "Uploading attachment" : "Attach a file"} aria-busy={uploadingFiles}>
            <Icon name="plus" size={18} />
            <input type="file" multiple accept="image/jpeg,image/png,image/webp,application/pdf" disabled={busy || uploadingFiles} onChange={(event) => { void addFiles(event.target.files); event.currentTarget.value = ""; }} />
          </label>
          <input type="text" value={message} maxLength={2000} onChange={(event) => setMessage(event.target.value)} placeholder="Type a message…" aria-label="Type a message" />
          <button className="ar-send" type="submit" aria-busy={busy} disabled={busy || uploadingFiles || !message.trim()} aria-label="Send reply"><Icon name="send" size={18} /></button>
        </form>}
        {!isResolved && uploadingFiles && <Loader size={24} label="Uploading attachment…" />}
        {!isResolved && files.length > 0 && <p className="ar-fine">Attached: {files.map((file) => file.fileName).join(", ")}</p>}
        {error && <p className="ar-msg err" role="alert">{error}</p>}
      </>}
    </main>
  </div>;
}

/* Compatibility exports used by vendor, driver and order support routes. */
export function SupportCenter({ role, basePath }: { role: "customer" | "vendor" | "driver"; basePath: string }) {
  if (role === "customer") return <CustomerSupportCenter />;

  return <main className="support-page">
    <Link className="support-back" href={role === "vendor" ? "/vendor" : "/driver/account"}>{"<"} Back</Link>
    <p className="support-kicker">{role === "vendor" ? "Vendor support" : "Driver support"}</p>
    <h1>Help</h1>
    <div className="support-choice-grid">
      <Link className="support-choice-card" href={`${basePath}/new`}>
        <span aria-hidden="true">💬</span><strong>Start a request</strong><small>Tell us what happened and attach evidence if needed.</small>
      </Link>
    </div>
  </main>;
}

export function SupportRequestForm({ basePath, orderId }: { basePath: string; orderId?: string }) {
  void basePath;
  return <CustomerSupportForm orderId={orderId} />;
}

export function SupportThread({ role, basePath, ticketId }: { role: "customer" | "vendor" | "driver"; basePath: string; ticketId: string }) {
  void role;
  void basePath;
  return <CustomerSupportThread ticketId={ticketId} />;
}
