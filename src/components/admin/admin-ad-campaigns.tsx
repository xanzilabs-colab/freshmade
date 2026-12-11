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
  created_at: string;
};

function vendorName(campaign: Campaign) {
  const vendor = Array.isArray(campaign.vendors) ? campaign.vendors[0] : campaign.vendors;
  return vendor?.business_name ?? "Vendor";
}

export function AdminAdCampaigns() {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  async function load() {
    const response = await fetch("/api/admin/ad-campaigns", { cache: "no-store" });
    const body = await response.json() as { campaigns?: Campaign[]; error?: string };
    if (!response.ok) throw new Error(body.error ?? "Could not load campaigns.");
    setCampaigns(body.campaigns ?? []);
  }

  useEffect(() => { void load().catch((reason) => setError(reason instanceof Error ? reason.message : "Could not load campaigns.")); }, []);

  async function action(campaign: Campaign, next: "approve" | "reject") {
    setBusy(campaign.id);
    setError("");
    try {
      const reason = next === "reject" ? window.prompt("Rejection reason (optional)")?.trim() || undefined : undefined;
      const confirmPayment = campaign.payment_method === "manual_eft_cash"
        ? window.confirm("Confirm that the Cash/EFT payment has been received?")
        : false;
      if (campaign.payment_method === "manual_eft_cash" && !confirmPayment) return;
      const response = await fetch("/api/admin/ad-campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: next, campaignId: campaign.id, ...(reason ? { reason } : {}), confirmPayment }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not update campaign.");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update campaign.");
    } finally {
      setBusy("");
    }
  }

  const queue = campaigns.filter((campaign) => ["pending_review", "pending_payment"].includes(campaign.status));

  return <section>
    {error && <p role="alert" className="mb-4 rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]">{error}</p>}
    {queue.length ? <div className="grid gap-4">{queue.map((campaign) => <article key={campaign.id} className="card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-xl font-black">{vendorName(campaign)}</h2><p className="text-sm text-[var(--text-2)]">{campaign.placement.replaceAll("_", " ")} · {campaign.duration_hours} hours · R{Number(campaign.price).toFixed(2)}</p><p className="text-xs text-[var(--text-2)]">{campaign.payment_method.replaceAll("_", " ")} · {campaign.payment_status}</p></div><span className="rounded-full bg-[var(--bg)] px-3 py-1 text-xs font-bold">{campaign.status.replaceAll("_", " ")}</span></div>
      <div className="mt-4 overflow-hidden rounded-2xl" style={{ background: campaign.accent_color, color: "#fff" }}>
        {campaign.image_url && <Image className="h-44 w-full object-cover" src={campaign.image_url} alt="" width={800} height={400} unoptimized />}
        <div className="p-4"><h3 className="text-xl font-black">{campaign.headline ?? "Store campaign"}</h3>{campaign.subtext && <p className="mt-1 text-sm">{campaign.subtext}</p>}<span className="mt-3 inline-block rounded-full bg-white px-3 py-2 text-xs font-bold text-black">{campaign.cta_label}</span></div>
      </div>
      <div className="mt-4 flex gap-2"><button type="button" className="btn btn-primary" disabled={Boolean(busy)} onClick={() => void action(campaign, "approve")}>{busy === campaign.id ? "Saving…" : "Approve & Go Live"}</button><button type="button" className="btn btn-secondary" disabled={Boolean(busy)} onClick={() => void action(campaign, "reject")}>Reject</button></div>
    </article>)}</div> : <p className="card p-5 text-[var(--text-2)]">No campaigns are waiting for review.</p>}
  </section>;
}
