"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { zar } from "@/lib/money";
import { VendorOrdersBoard, type VendorDemoOrder } from "./orders-board";
import { LivestockControls } from "./livestock-controls";

type Vendor = { business_name: string; status: string; status_reason?: string | null; is_checked_in: boolean; is_demo?: boolean };
type Checklist = { items: boolean; hours: boolean; location: boolean; bank: boolean; idDocument: boolean; selfie: boolean; bankProof: boolean; complianceDueAt: string | null };
type LivestockDailyStatus = { isLivestock: boolean; stockUpdatedToday: boolean };

const greet = () => { const h = new Date().getHours(); return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"; };

export function VendorHome({ vendor: initial, wallet, readOnly = false, initialOrders = [] }: { vendor: Vendor; wallet: { available_cents: number; pending_cents: number } | null; readOnly?: boolean; initialOrders?: VendorDemoOrder[] }) {
  const [vendor, setVendor] = useState(initial);
  const [checklist, setChecklist] = useState<Checklist | null>(null);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [updatingShopStatus, setUpdatingShopStatus] = useState(false);
  const [livestockDailyStatus, setLivestockDailyStatus] = useState<LivestockDailyStatus | null>(null);

  useEffect(() => {
    if (readOnly) return;
    fetch("/api/vendor/dashboard").then((r) => r.json()).then((body: { completeness?: Checklist }) => { if (body.completeness) setChecklist(body.completeness); }).catch(() => setError("Could not load the setup checklist."));
  }, [readOnly]);

  async function toggle(open: boolean) {
    if (updatingShopStatus) return;
    setUpdatingShopStatus(true);
    setError("");
    try {
      const response = await fetch("/api/vendor/dashboard", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "checkin", open }) });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not update your shop status.");
      setVendor((current) => ({ ...current, is_checked_in: open }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update your shop status.");
    } finally {
      setUpdatingShopStatus(false);
    }
  }
  async function submitForReview() {
    setSubmitting(true); setError("");
    try {
      const response = await fetch("/api/vendor/dashboard", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "submit" }) });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not submit your shop.");
      setVendor({ ...vendor, status: "pending_review" });
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not submit your shop."); }
    finally { setSubmitting(false); }
  }

  const steps: [string, boolean, string][] = checklist ? [
    ["Items with a photo", checklist.items, "/vendor/menu"],
    ["Opening hours", checklist.hours, "/vendor/settings/hours"],
    ["Confirmed location pin", checklist.location, "/vendor/settings/location"],
    ["Bank details", checklist.bank, "/vendor/settings/bank"],
    ["Government ID", checklist.idDocument, "/vendor/settings/profile"],
    ["Front-facing selfie", checklist.selfie, "/vendor/settings/profile"],
    ["Proof of account", checklist.bankProof, "/vendor/settings/bank"],
  ] : [];
  const doneCount = steps.filter((s) => s[1]).length;
  const complete = steps.length > 0 && doneCount === steps.length;
  const complianceExpired = Boolean(checklist?.complianceDueAt && Date.parse(checklist.complianceDueAt) <= Date.now());
  const showSetupChecklist = vendor.status === "draft" || vendor.status === "pending_review";
  const shopIsOpen = vendor.is_checked_in && (
    readOnly || (livestockDailyStatus !== null
      && (!livestockDailyStatus.isLivestock || livestockDailyStatus.stockUpdatedToday))
  );
  const first = vendor.business_name.split(" ")[0].replace(/['’]s$/, "");

  return <main className="vendor-page vendor-home">
    <h1>{greet()}, {first}</h1>
    <p className="vendor-sub">{vendor.business_name} · {vendor.status === "active" ? "Verified shop" : <span style={{ textTransform: "capitalize" }}>{vendor.status.replace("_", " ")}</span>}</p>
    {["suspended", "revoked"].includes(vendor.status) && <p className="vendor-note" role="status">{vendor.status === "revoked" ? "Your vendor account has been revoked." : "Your vendor account is suspended."}{vendor.status_reason ? ` Reason: ${vendor.status_reason}` : ""} Contact FreshMade support if you believe this is a mistake.</p>}

    <div className="card vendor-openc">
      <div className="t"><b>{shopIsOpen ? "You are taking orders" : "You are closed"}</b><small>{shopIsOpen ? "Customers can order from you now" : "Customers cannot order until you open"}</small></div>
      {!readOnly && <button type="button" className="vendor-sw" role="switch" aria-busy={updatingShopStatus} aria-checked={shopIsOpen} aria-label={shopIsOpen ? "Close shop to new orders" : "Open shop to orders"} disabled={updatingShopStatus || livestockDailyStatus === null} onClick={() => void toggle(!shopIsOpen)} />}
    </div>
    {!readOnly && <LivestockControls onDailyStatus={setLivestockDailyStatus} />}

    <div className="vendor-hero">
      <small>AVAILABLE BALANCE</small>
      <div className="big">{zar(wallet?.available_cents ?? 0)}</div>
      <div className="row"><div><b>{zar(wallet?.pending_cents ?? 0)}</b><span>Pending</span></div><div><b>{readOnly ? initialOrders.length : <Link href="/vendor/orders">Open</Link>}</b><span>Today’s orders</span></div></div>
    </div>

    {vendor.is_demo && <p className="vendor-note">{readOnly ? "This is a public, read-only preview using fictional sample data. Sign in with the owner's WhatsApp number to manage the shop." : "Demo workspace: sample orders and trends are fictional. Menu edits are saved, but demo sales do not create withdrawable funds."}</p>}
    {vendor.status === "pending_review" && !readOnly && <p className="vendor-note" role="status">Your shop is pending review. You can complete any outstanding approval checklist items below while it is reviewed.</p>}
    {vendor.status === "active" && checklist?.complianceDueAt && <p className="vendor-note">{complianceExpired ? "New orders are paused until you upload your ID, front-facing selfie, and proof of account." : `Upload your ID, front-facing selfie, and proof of account by ${new Date(checklist.complianceDueAt).toLocaleDateString()} to keep accepting new orders.`} <Link href="/vendor/settings/profile">Upload identity documents</Link> · <Link href="/vendor/settings/bank">Upload bank proof</Link></p>}
    {error && <p role="alert" className="fm-snackbar fm-snackbar--error">{error}</p>}

    {showSetupChecklist && !readOnly && checklist && <div className="card vendor-setup">
      <div className="vendor-sec-h" style={{ margin: 0 }}><h3>{vendor.status === "pending_review" ? "Approval checklist" : "Finish setting up"}</h3><span style={{ fontWeight: 700, color: "var(--greendk)" }}>{doneCount} of {steps.length}</span></div>
      <div className="bar"><u style={{ width: `${(doneCount / steps.length) * 100}%` }} /></div>
      {steps.map(([label, done, href]) => <Link key={label} href={href} className={`vendor-step ${done ? "d" : ""}`}><span className="ck">{done ? "✓" : ""}</span><span><b>{label}</b></span><span className="go">›</span></Link>)}
      {vendor.status === "draft" && <button className="btn btn-primary" aria-busy={submitting} style={{ width: "100%", marginTop: 14 }} onClick={() => void submitForReview()} disabled={!complete || submitting}>{submitting ? "Submitting…" : "Submit for review"}</button>}
      {vendor.status === "pending_review" && complete && <p className="vendor-note">Your checklist is complete. FreshMade can finish reviewing your shop.</p>}
    </div>}

    {!readOnly && <div className="vendor-qa">
      <Link href="/vendor/menu/new"><span className="qi">+</span>Add item</Link>
      <Link href="/vendor/promotions"><span className="qi">%</span>New promo</Link>
      <Link href="/vendor/share"><span className="qi">↗</span>Share shop</Link>
    </div>}

    <section className="vendor-sec">
      <div className="vendor-sec-h"><h2>Live orders</h2>{!readOnly && <Link href="/vendor/orders">All orders</Link>}</div>
      <VendorOrdersBoard readOnly={readOnly} initialOrders={initialOrders} />
    </section>

    <section className="vendor-sec">
      <div className="vendor-sec-h"><h2>Wallet</h2><Link href="/vendor/wallet">Open wallet</Link></div>
      <div className="vendor-two"><div className="card vendor-kpi"><small>Available</small><b>{zar(wallet?.available_cents ?? 0)}</b></div><div className="card vendor-kpi"><small>Pending</small><b>{zar(wallet?.pending_cents ?? 0)}</b></div></div>
    </section>
  </main>;
}