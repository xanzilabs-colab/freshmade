"use client";

import Image from "next/image";
import { useEffect, useState } from "react";

type Campaign = {
  id: string;
  vendors?: { business_name?: string } | { business_name?: string }[];
  placement: string;
  template_type: string;
  duration_code: string;
  duration_hours: number;
  price: number;
  headline: string | null;
  subtext: string | null;
  cta_label: string;
  image_url: string | null;
  accent_color: string;
  payment_method: string;
  payment_status: string;
  status: string;
  moderation_note: string | null;
  starts_at: string | null;
  expires_at: string | null;
  created_at: string;
};

type VisibilityBooking = {
  id: string;
  vendor_id: string;
  vendors?: { business_name?: string } | { business_name?: string }[];
  type: string;
  product_id: string | null;
  products?: { name?: string } | { name?: string }[];
  duration_days: number;
  price_cents: number;
  payment_method: string;
  payment_status: string;
  status: string;
  created_at: string;
  starts_at: string | null;
  ends_at: string | null;
};

function vendorName(campaign: Campaign) {
  const vendor = Array.isArray(campaign.vendors) ? campaign.vendors[0] : campaign.vendors;
  return vendor?.business_name ?? "Vendor";
}

function visibilityVendorName(booking: VisibilityBooking) {
  const vendor = Array.isArray(booking.vendors) ? booking.vendors[0] : booking.vendors;
  return vendor?.business_name ?? "Vendor";
}

function visibilityProductName(booking: VisibilityBooking) {
  const product = Array.isArray(booking.products) ? booking.products[0] : booking.products;
  return product?.name ?? null;
}

export function AdminAdCampaigns() {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [visibilityBookings, setVisibilityBookings] = useState<VisibilityBooking[]>([]);
  const [pendingVisibilityBookings, setPendingVisibilityBookings] = useState<VisibilityBooking[]>([]);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function load() {
    const response = await fetch("/api/admin/ad-campaigns", { cache: "no-store" });
    const body = await response.json() as {
      campaigns?: Campaign[];
      visibilityBookings?: VisibilityBooking[];
      pendingVisibilityBookings?: VisibilityBooking[];
      error?: string;
    };
    if (!response.ok) throw new Error(body.error ?? "Could not load campaigns.");
    setCampaigns(body.campaigns ?? []);
    setVisibilityBookings(body.visibilityBookings ?? []);
    setPendingVisibilityBookings(body.pendingVisibilityBookings ?? []);
  }

  useEffect(() => { void load().catch((reason) => setError(reason instanceof Error ? reason.message : "Could not load campaigns.")); }, []);

  async function saveAction(campaign: Campaign, action: "approve" | "reject" | "pause" | "resume" | "remove") {
    setBusy(campaign.id);
    setError("");
    setMessage("");
    try {
      const reason = action === "reject" ? window.prompt("Rejection reason (optional)")?.trim() || undefined : undefined;
      const confirmPayment = action === "approve" && campaign.payment_method === "manual_eft_cash"
        ? window.confirm("Confirm that the Cash/EFT payment has been received?")
        : false;
      if (action === "approve" && campaign.payment_method === "manual_eft_cash" && !confirmPayment) return;
      if (action === "remove" && !window.confirm("Remove this campaign from the customer app?")) return;
      const response = await fetch("/api/admin/ad-campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, campaignId: campaign.id, confirmPayment, ...(reason ? { reason } : {}) }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not update campaign.");
      setMessage(action === "approve"
        ? "Payment confirmed. The campaign is live."
        : action === "pause" ? "Campaign paused."
          : action === "resume" ? "Campaign resumed."
            : action === "remove" ? "Campaign removed from customer placements."
              : "Campaign rejected.");
      try {
        await load();
      } catch {
        setMessage((current) => `${current} The update succeeded, but the campaign list could not be refreshed.`);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update campaign.");
    } finally {
      setBusy("");
    }
  }

  async function saveNote(campaign: Campaign) {
    setBusy(campaign.id);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/ad-campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "save_note", campaignId: campaign.id, note: campaign.moderation_note ?? "" }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not save moderation note.");
      setMessage("Moderation note saved.");
      try {
        await load();
      } catch {
        setMessage("Moderation note saved, but the campaign list could not be refreshed.");
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save moderation note.");
    } finally {
      setBusy("");
    }
  }

  async function moderateVisibilityBooking(booking: VisibilityBooking, action: "approve_visibility" | "reject_visibility") {
    const key = `visibility:${booking.id}`;
    const reason = action === "reject_visibility" ? window.prompt("Rejection reason (optional)") : undefined;
    if (reason === null) return;
    setBusy(key);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/ad-campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, bookingId: booking.id, ...(reason?.trim() ? { reason: reason.trim() } : {}) }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not update shop visibility booking.");
      setMessage(action === "approve_visibility"
        ? "Shop visibility approved. Its booking period has started."
        : "Shop visibility booking rejected.");
      try {
        await load();
      } catch {
        setMessage((current) => `${current} The update succeeded, but the approvals list could not be refreshed.`);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update shop visibility booking.");
    } finally {
      setBusy("");
    }
  }

  function campaignCard(campaign: Campaign) {
    const awaiting = ["pending_review", "pending_payment"].includes(campaign.status);
    return <article key={campaign.id} className="card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-xl font-black">{vendorName(campaign)}</h2><p className="text-sm text-[var(--text-2)]">{campaign.placement.replaceAll("_", " ")} · {campaign.duration_hours} hours · R{Number(campaign.price).toFixed(2)}</p><p className="text-xs text-[var(--text-2)]">{campaign.payment_method.replaceAll("_", " ")} · {campaign.payment_status}</p></div><span className="rounded-full bg-[var(--bg)] px-3 py-1 text-xs font-bold">{campaign.status.replaceAll("_", " ")}</span></div>
      {campaign.starts_at && <p className="mt-2 text-xs text-[var(--text-2)]">Starts {new Date(campaign.starts_at).toLocaleString()}{campaign.expires_at ? ` · Ends ${new Date(campaign.expires_at).toLocaleString()}` : ""}</p>}
      <div className="mt-4 overflow-hidden rounded-2xl" style={{ background: campaign.accent_color, color: "#fff" }}>
        {campaign.image_url && <Image className="h-44 w-full object-cover" src={campaign.image_url} alt="" width={800} height={400} unoptimized />}
        <div className="p-4"><h3 className="text-xl font-black">{campaign.headline ?? "Store campaign"}</h3>{campaign.subtext && <p className="mt-1 text-sm">{campaign.subtext}</p>}<span className="mt-3 inline-block rounded-full bg-white px-3 py-2 text-xs font-bold text-black">{campaign.cta_label}</span></div>
      </div>
      <label className="mt-4 grid gap-2 text-sm font-bold">Moderation note
        <textarea className="min-h-20 w-full rounded-xl border border-[var(--line)] bg-white p-3 font-normal" maxLength={2000} value={campaign.moderation_note ?? ""} placeholder="Explain any changes required or moderation decision." onChange={(event) => {
          setCampaigns((current) => current.map((item) => item.id === campaign.id ? { ...item, moderation_note: event.target.value } : item));
        }} />
      </label>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className="btn btn-secondary" disabled={Boolean(busy)} onClick={() => void saveNote(campaign)}>{busy === campaign.id ? "Saving…" : "Save moderation note"}</button>
        {awaiting && <button type="button" className="btn btn-primary" disabled={Boolean(busy)} onClick={() => void saveAction(campaign, "approve")}>{campaign.payment_method === "manual_eft_cash" ? "Confirm payment & go live" : "Approve & go live"}</button>}
        {awaiting && <button type="button" className="btn btn-secondary" disabled={Boolean(busy)} onClick={() => void saveAction(campaign, "reject")}>Reject</button>}
        {campaign.status === "active" && <button type="button" className="btn btn-secondary" disabled={Boolean(busy)} onClick={() => void saveAction(campaign, "pause")}>Pause</button>}
        {campaign.status === "paused" && <>
          <button type="button" className="btn btn-primary" disabled={Boolean(busy)} onClick={() => void saveAction(campaign, "resume")}>Resume</button>
          <button type="button" className="btn btn-secondary" disabled={Boolean(busy)} onClick={() => void saveAction(campaign, "remove")}>Remove</button>
        </>}
        {campaign.status === "active" && <button type="button" className="btn btn-secondary" disabled={Boolean(busy)} onClick={() => void saveAction(campaign, "remove")}>Remove</button>}
      </div>
    </article>;
  }

  const visibilityHistory = visibilityBookings.filter((booking) => booking.status !== "pending_review" || booking.payment_status !== "paid");
  const awaiting = campaigns.filter((campaign) => ["pending_review", "pending_payment"].includes(campaign.status));
  const live = campaigns.filter((campaign) => ["active", "paused"].includes(campaign.status));
  const history = campaigns.filter((campaign) => !["pending_review", "pending_payment", "active", "paused"].includes(campaign.status));

  return <section className="grid gap-6">
    {error && <p role="alert" className="rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]">{error}</p>}
    {message && <p role="status" className="rounded-xl bg-[var(--success-bg)] p-3 text-sm text-[var(--success)]">{message}</p>}
    <div>
      <h2 className="mb-3 text-lg font-black">Shop visibility approvals ({pendingVisibilityBookings.length})</h2>
      {pendingVisibilityBookings.length ? <div className="grid gap-4">{pendingVisibilityBookings.map((booking) => {
        const key = `visibility:${booking.id}`;
        return <article key={booking.id} className="card flex flex-wrap items-center justify-between gap-3 p-5">
          <div>
            <h3 className="text-xl font-black">{visibilityVendorName(booking)}</h3>
            <p className="text-sm text-[var(--text-2)]">{booking.type.replaceAll("_", " ")} · {booking.duration_days} days · R{(booking.price_cents / 100).toFixed(2)}</p>
            {booking.type === "sponsored_product" && visibilityProductName(booking) && <p className="text-sm text-[var(--text-2)]">Selected product: {visibilityProductName(booking)}</p>}
            <p className="text-xs text-[var(--text-2)]">{booking.payment_method.replaceAll("_", " ")} · {booking.payment_status} · submitted {new Date(booking.created_at).toLocaleString()}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-primary" disabled={Boolean(busy)} onClick={() => void moderateVisibilityBooking(booking, "approve_visibility")}>
              {busy === key ? "Saving…" : "Approve and start"}
            </button>
            <button type="button" className="btn btn-secondary" disabled={Boolean(busy)} onClick={() => void moderateVisibilityBooking(booking, "reject_visibility")}>Reject</button>
          </div>
        </article>;
      })}</div> : <p className="card p-5 text-[var(--text-2)]">No paid shop visibility requests are waiting for approval.</p>}
    </div>
    <div><h2 className="mb-3 text-lg font-black">Awaiting payment or review ({awaiting.length})</h2>{awaiting.length ? <div className="grid gap-4">{awaiting.map(campaignCard)}</div> : <p className="card p-5 text-[var(--text-2)]">No campaigns are waiting for payment confirmation.</p>}</div>
    <div><h2 className="mb-3 text-lg font-black">Live campaigns ({live.length})</h2>{live.length ? <div className="grid gap-4">{live.map(campaignCard)}</div> : <p className="card p-5 text-[var(--text-2)]">No live campaigns.</p>}</div>
    <div>
      <h2 className="mb-3 text-lg font-black">Recent shop visibility bookings</h2>
      {visibilityHistory.length ? <div className="grid gap-2">{visibilityHistory.map((booking) => <p key={booking.id} className="card p-4 text-sm">
        <strong>{visibilityVendorName(booking)}</strong> · {booking.type.replaceAll("_", " ")} · {booking.duration_days} days · R{(booking.price_cents / 100).toFixed(2)} · {booking.status.replaceAll("_", " ")} · {booking.payment_status}
        {booking.type === "sponsored_product" && visibilityProductName(booking) && ` · ${visibilityProductName(booking)}`}
        {booking.ends_at && ` · ends ${new Date(booking.ends_at).toLocaleString()}`}
      </p>)}</div> : <p className="card p-4 text-sm text-[var(--text-2)]">No other shop visibility bookings yet.</p>}
    </div>
    {history.length > 0 && <div><h2 className="mb-3 text-lg font-black">Campaign history ({history.length})</h2><div className="grid gap-4">{history.map(campaignCard)}</div></div>}
  </section>;
}
