"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { zar } from "@/lib/money";
import { VendorOrdersBoard } from "./orders-board";

type Vendor = { business_name: string; status: string; is_checked_in: boolean; is_demo?: boolean };
export function VendorHome({ vendor: initial, wallet }: { vendor: Vendor; wallet: { available_cents: number; pending_cents: number } | null }) {
  const [vendor, setVendor] = useState(initial);
  const [checklist, setChecklist] = useState<{ items: boolean; hours: boolean; location: boolean; bank: boolean; idDocument: boolean; selfie: boolean; bankProof: boolean; complianceDueAt: string | null } | null>(null);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  useEffect(() => {
    fetch("/api/vendor/dashboard").then((response) => response.json()).then((body: { completeness?: typeof checklist }) => { if (body.completeness) setChecklist(body.completeness); }).catch(() => setError("Could not load the setup checklist."));
  }, []);
  async function toggle(open: boolean) {
    const response = await fetch("/api/vendor/dashboard", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "checkin", open }) });
    const body = await response.json() as { error?: string };
    if (!response.ok) setError(body.error ?? "Could not update your shop status.");
    else setVendor({ ...vendor, is_checked_in: open });
  }
  async function submitForReview() {
    setSubmitting(true);
    setError("");
    try {
      const response = await fetch("/api/vendor/dashboard", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "submit" }) });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not submit your shop.");
      setVendor({ ...vendor, status: "pending_review" });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not submit your shop.");
    } finally {
      setSubmitting(false);
    }
  }
  const complete = checklist && checklist.items && checklist.hours && checklist.location && checklist.bank && checklist.idDocument && checklist.selfie && checklist.bankProof;
  const complianceExpired = Boolean(checklist?.complianceDueAt && Date.parse(checklist.complianceDueAt) <= Date.now());
  return <main className="mx-auto max-w-4xl px-4 py-6"><div className="flex flex-wrap items-center justify-between gap-4"><div><p className="text-sm font-bold uppercase tracking-widest text-[var(--primary-700)]">Vendor overview</p><h1 className="mt-1 text-3xl font-black">{vendor.business_name}</h1></div><div className="flex items-center gap-3"><span className="text-sm font-bold">{vendor.is_checked_in ? "Open" : "Closed"}</span><button aria-label="Toggle shop open status" onClick={() => void toggle(!vendor.is_checked_in)} className={`relative h-8 w-[52px] rounded-full ${vendor.is_checked_in ? "bg-[var(--primary-600)]" : "bg-gray-300"}`}><span className={`absolute top-0.5 h-7 w-7 rounded-full bg-white transition-all ${vendor.is_checked_in ? "left-6" : "left-0.5"}`} /></button></div></div>
    <p className="mt-3 inline-flex rounded-full bg-[var(--info-bg)] px-3 py-1 text-sm font-bold text-[var(--info)]">{vendor.status.replace("_", " ")}</p>
    {vendor.is_demo && <p className="mt-3 rounded-xl bg-[var(--warn-bg)] p-3 text-sm text-[var(--warn)]">Demo workspace: sample orders and trends are fictional. Menu edits are saved, but demo sales do not create withdrawable funds.</p>}
    {vendor.status === "active" && checklist?.complianceDueAt && <p className="mt-3 rounded-xl bg-[var(--warn-bg)] p-3 text-sm text-[var(--warn)]">{complianceExpired ? "New orders are paused until you upload your ID, front-facing selfie, and proof of account." : `Upload your ID, front-facing selfie, and proof of account by ${new Date(checklist.complianceDueAt).toLocaleDateString()} to keep accepting new orders.`} <Link className="font-bold underline" href="/vendor/settings/profile">Upload identity documents</Link> · <Link className="font-bold underline" href="/vendor/settings/bank">Upload bank proof</Link></p>}
    {error && <p role="alert" className="mt-4 rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]">{error}</p>}
    {vendor.status === "draft" && <section className="card mt-5 p-5"><h2 className="text-lg font-extrabold">Get ready to go live</h2><p className="mt-1 text-sm text-[var(--text-2)]">Complete your shop details, then submit for review.</p>{checklist && <ul className="mt-4 space-y-3 text-sm">{[["Items with a photo", checklist.items, "/vendor/menu"], ["Opening hours", checklist.hours, "/vendor/settings/hours"], ["Confirmed location pin", checklist.location, "/vendor/settings/location"], ["Bank details", checklist.bank, "/vendor/settings/bank"], ["Government ID", checklist.idDocument, "/vendor/settings/profile"], ["Front-facing selfie", checklist.selfie, "/vendor/settings/profile"], ["Proof of account", checklist.bankProof, "/vendor/settings/bank"]].map(([label, done, href]) => <li key={String(label)}><Link className="flex items-center justify-between" href={String(href)}><span>{done ? "✓" : "○"} {label}</span><span>›</span></Link></li>)}</ul>}<button className="btn btn-primary mt-5 w-full" onClick={() => void submitForReview()} disabled={!complete || submitting}>{submitting ? "Submitting…" : "Submit for review"}</button></section>}
    <section className="mt-5 grid gap-3 sm:grid-cols-3"><article className="card p-4"><p className="text-sm text-[var(--text-2)]">Available balance</p><p className="mt-2 text-2xl font-black">{zar(wallet?.available_cents ?? 0)}</p></article><article className="card p-4"><p className="text-sm text-[var(--text-2)]">Pending balance</p><p className="mt-2 text-2xl font-black">{zar(wallet?.pending_cents ?? 0)}</p></article><article className="card p-4"><p className="text-sm text-[var(--text-2)]">Today’s orders</p><Link className="mt-2 block text-2xl font-black" href="/vendor/orders">Open orders →</Link></article></section>
    <section className="mt-7"><div className="mb-3 flex items-center justify-between"><h2 className="text-xl font-extrabold">Order board</h2><Link className="text-sm font-bold text-[var(--primary-700)]" href="/vendor/orders">All orders →</Link></div><VendorOrdersBoard /></section>
  </main>;
}
