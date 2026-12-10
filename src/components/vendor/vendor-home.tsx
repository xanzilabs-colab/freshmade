"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { zar } from "@/lib/money";
import { foodSafetyPolicy, vendorTerms, type VendorLegalDocument } from "@/lib/vendor-legal-documents";
import { VendorOrdersBoard, type VendorDemoOrder } from "./orders-board";
import { LivestockControls } from "./livestock-controls";

type Vendor = {
  business_name: string;
  status: string;
  status_reason?: string | null;
  is_checked_in: boolean;
  is_demo?: boolean;
  proxy_approved_at?: string | null;
  orders_paused?: boolean;
};
type Checklist = {
  items: boolean;
  hours: boolean;
  location: boolean;
  bank: boolean;
  idDocument: boolean;
  selfie: boolean;
  bankProof: boolean;
  complianceDueAt: string | null;
  agreedToVendorTerms: boolean;
  agreedToFoodSafety: boolean;
  legalSignatureTimestamp: string | null;
};
type LivestockDailyStatus = { isLivestock: boolean; stockUpdatedToday: boolean };
type OrderLoad = { activeOrders: number; highVolume: boolean; capacityReached: boolean };

const greet = () => { const h = new Date().getHours(); return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"; };

function AgreementText({ document }: { document: VendorLegalDocument }) {
  return <div className="vendor-legal-scroll" tabIndex={0} aria-label={`${document.title} full text`}>
    {document.sections.map((section) => <section key={section.heading}>
      <h4>{section.heading}</h4>
      {section.paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
    </section>)}
  </div>;
}

function AgreementCheckbox({
  id,
  checked,
  disabled,
  onChange,
  children,
}: {
  id: string;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
  children: React.ReactNode;
}) {
  return <div className="vendor-legal-consent">
    <input id={id} type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
    <label htmlFor={id}>{children}</label>
  </div>;
}

export function VendorHome({ vendor: initial, wallet, readOnly = false, initialOrders = [] }: { vendor: Vendor; wallet: { available_cents: number; pending_cents: number } | null; readOnly?: boolean; initialOrders?: VendorDemoOrder[] }) {
  const [vendor, setVendor] = useState(initial);
  const [checklist, setChecklist] = useState<Checklist | null>(null);
  const [agreementDraft, setAgreementDraft] = useState({ agreedToVendorTerms: false, agreedToFoodSafety: false });
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [updatingShopStatus, setUpdatingShopStatus] = useState(false);
  const [savingAgreement, setSavingAgreement] = useState(false);
  const [livestockDailyStatus, setLivestockDailyStatus] = useState<LivestockDailyStatus | null>(null);
  const [orderLoad, setOrderLoad] = useState<OrderLoad | null>(null);

  useEffect(() => {
    if (readOnly) return;
    let active = true;
    const refresh = () => fetch("/api/vendor/dashboard", { cache: "no-store" }).then((r) => r.json()).then((body: { completeness?: Checklist; vendor?: Vendor; orderLoad?: OrderLoad }) => {
      if (!active) return;
      if (body.vendor) setVendor(body.vendor);
      if (body.orderLoad) setOrderLoad(body.orderLoad);
      if (body.completeness) {
        setChecklist(body.completeness);
        setAgreementDraft({
          agreedToVendorTerms: body.completeness.agreedToVendorTerms,
          agreedToFoodSafety: body.completeness.agreedToFoodSafety,
        });
      }
    }).catch(() => { if (active) setError("Could not load shop status."); });
    void refresh();
    const timer = window.setInterval(() => void refresh(), 15000);
    return () => { active = false; window.clearInterval(timer); };
  }, [readOnly]);

  async function updateAgreement(key: "agreedToVendorTerms" | "agreedToFoodSafety", checked: boolean) {
    if (savingAgreement || !checklist) return;
    const next = { ...agreementDraft, [key]: checked };
    setAgreementDraft(next);
    setSavingAgreement(true);
    setError("");
    try {
      const response = await fetch("/api/vendor/dashboard", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "legal_agreements", ...next }),
      });
      const body = await response.json() as { error?: string; completeness?: Pick<Checklist, "agreedToVendorTerms" | "agreedToFoodSafety" | "legalSignatureTimestamp"> };
      if (!response.ok || !body.completeness) throw new Error(body.error ?? "Could not save your legal agreements.");
      setAgreementDraft({
        agreedToVendorTerms: body.completeness.agreedToVendorTerms,
        agreedToFoodSafety: body.completeness.agreedToFoodSafety,
      });
      setChecklist((current) => current ? { ...current, ...body.completeness } : current);
      if (!body.completeness.agreedToVendorTerms || !body.completeness.agreedToFoodSafety) {
        setVendor((current) => ({ ...current, is_checked_in: false }));
      }
    } catch (reason) {
      setAgreementDraft({
        agreedToVendorTerms: checklist.agreedToVendorTerms,
        agreedToFoodSafety: checklist.agreedToFoodSafety,
      });
      setError(reason instanceof Error ? reason.message : "Could not save your legal agreements.");
    } finally {
      setSavingAgreement(false);
    }
  }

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
  async function togglePause(paused: boolean) {
    if (updatingShopStatus) return;
    setUpdatingShopStatus(true);
    setError("");
    try {
      const response = await fetch("/api/vendor/dashboard", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "pause_orders", paused }),
      });
      const body = await response.json() as { error?: string; ordersPaused?: boolean };
      if (!response.ok || body.ordersPaused === undefined) throw new Error(body.error ?? "Could not update order pause.");
      setVendor((current) => ({ ...current, orders_paused: body.ordersPaused }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update order pause.");
    } finally {
      setUpdatingShopStatus(false);
    }
  }
  async function submitForReview() {
    setSubmitting(true); setError("");
    try {
      const response = await fetch("/api/vendor/dashboard", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "submit" }) });
      const body = await response.json() as { error?: string; status?: string; proxyApprovedAt?: string | null };
      if (!response.ok) throw new Error(body.error ?? "Could not submit your shop.");
      setVendor((current) => ({ ...current, status: body.status ?? "proxy_approved", proxy_approved_at: body.proxyApprovedAt ?? null }));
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
    ["Legal Agreements & Accountability", agreementDraft.agreedToVendorTerms && agreementDraft.agreedToFoodSafety, "#vendor-legal-agreements"],
  ] : [];
  const doneCount = steps.filter((s) => s[1]).length;
  const complete = steps.length > 0 && doneCount === steps.length;
  const complianceExpired = Boolean(checklist?.complianceDueAt && Date.parse(checklist.complianceDueAt) <= Date.now());
  const showSetupChecklist = vendor.status === "draft" || vendor.status === "pending_review";
  const legalAgreementsComplete = vendor.is_demo || (agreementDraft.agreedToVendorTerms && agreementDraft.agreedToFoodSafety);
  const proxyReviewDeadline = vendor.proxy_approved_at
    ? new Date(Date.parse(vendor.proxy_approved_at) + 7 * 24 * 60 * 60 * 1000)
    : null;
  const proxyApprovalExpired = vendor.status === "proxy_approved"
    && (!proxyReviewDeadline || Number.isNaN(proxyReviewDeadline.getTime()) || proxyReviewDeadline.getTime() <= Date.now());
  const canOpenShop = vendor.status === "active" || (vendor.status === "proxy_approved" && !proxyApprovalExpired);
  const showLegalAgreements = !readOnly && checklist && (
    showSetupChecklist
    || (["active", "suspended", "revoked"].includes(vendor.status) && !legalAgreementsComplete)
  );
  const shopIsOpen = vendor.is_checked_in && (
    readOnly || ((vendor.status === "active" || (vendor.status === "proxy_approved" && !proxyApprovalExpired))
      && legalAgreementsComplete && livestockDailyStatus !== null
      && (!livestockDailyStatus.isLivestock || livestockDailyStatus.stockUpdatedToday))
  );
  const first = vendor.business_name.split(" ")[0].replace(/['’]s$/, "");

  return <main className="vendor-page vendor-home">
    <h1>{greet()}, {first}</h1>
    <p className="vendor-sub">{vendor.business_name} · {vendor.status === "active" ? "Verified shop" : vendor.status === "proxy_approved" ? "Temporarily approved" : <span style={{ textTransform: "capitalize" }}>{vendor.status.replaceAll("_", " ")}</span>}</p>
    {["suspended", "revoked", "rejected"].includes(vendor.status) && <p className="vendor-note" role="status">{vendor.status === "rejected" ? "FreshMade did not approve this vendor application." : vendor.status === "revoked" ? "Your vendor account has been revoked." : "Your vendor account is suspended."}{vendor.status_reason ? ` Reason: ${vendor.status_reason}` : ""} Contact FreshMade support if you need help.</p>}

    <div className="card vendor-openc">
      <div className="t"><b>{shopIsOpen ? "You are taking orders" : "You are closed"}</b><small>{shopIsOpen ? "Customers can order from you now" : "Customers cannot order until you open"}</small></div>
      {!readOnly && <button type="button" className="vendor-sw" role="switch" aria-busy={updatingShopStatus} aria-checked={shopIsOpen} aria-label={shopIsOpen ? "Close shop to new orders" : "Open shop to orders"} disabled={updatingShopStatus || savingAgreement || livestockDailyStatus === null || (!shopIsOpen && (!legalAgreementsComplete || !canOpenShop))} onClick={() => void toggle(!shopIsOpen)} />}
    </div>
    {!readOnly && canOpenShop && <div className="card vendor-openc">
      <div className="t"><b>{vendor.orders_paused ? "Orders are paused" : "Order pause"}</b><small>{vendor.orders_paused ? "Customers cannot place orders until you resume" : "Pause new customer orders without checking out of your shop"}</small></div>
      <button type="button" className="vendor-sw" role="switch" aria-busy={updatingShopStatus} aria-checked={Boolean(vendor.orders_paused)} aria-label={vendor.orders_paused ? "Resume orders" : "Pause orders"} disabled={updatingShopStatus} onClick={() => void togglePause(!vendor.orders_paused)} />
    </div>}
    {orderLoad?.highVolume && !vendor.orders_paused && <p className="vendor-note" role="status">High order volume: {orderLoad.activeOrders} incoming or active orders. Automatic acceptance pauses at your configured threshold; queued orders remain first in, first out.</p>}
    {orderLoad?.capacityReached && <p className="vendor-note" role="status">Your active-order limit has been reached. Customers can order again when an order is marked ready.</p>}
    {!readOnly && ["active", "suspended", "revoked"].includes(vendor.status) && !legalAgreementsComplete && <p className="vendor-note" role="status">{vendor.status === "active" ? "Your shop is closed until you accept both required legal agreements below." : "Accept both required legal agreements below before your account can be reinstated."}</p>}
    {!readOnly && <LivestockControls onDailyStatus={setLivestockDailyStatus} />}

    <div className="vendor-hero">
      <small>AVAILABLE BALANCE</small>
      <div className="big">{zar(wallet?.available_cents ?? 0)}</div>
      <div className="row"><div><b>{zar(wallet?.pending_cents ?? 0)}</b><span>Pending</span></div><div><b>{readOnly ? initialOrders.length : <Link href="/vendor/orders">Open</Link>}</b><span>Today’s orders</span></div></div>
    </div>

    {vendor.is_demo && <p className="vendor-note">{readOnly ? "This is a public, read-only preview using fictional sample data. Sign in with the owner's WhatsApp number to manage the shop." : "Demo workspace: sample orders and trends are fictional. Menu edits are saved, but demo sales do not create withdrawable funds."}</p>}
    {vendor.status === "proxy_approved" && !readOnly && !proxyApprovalExpired && <p className="vendor-note" role="status">Your shop has temporary approval while the FreshMade team reviews your documents and business details. You can open your shop during this period. Please check your Account page; this temporary approval ends {proxyReviewDeadline?.toLocaleString()}. Orders pause automatically if review is still pending then.</p>}
    {vendor.status === "proxy_approved" && !readOnly && proxyApprovalExpired && <p className="vendor-note" role="status">Your 7-day temporary approval period has ended, so your shop is paused while the FreshMade team reviews your account, shop details, and documents. You do not need to submit again; check your Account page for updates.</p>}
    {vendor.status === "pending_review" && !readOnly && <p className="vendor-note" role="status">{vendor.proxy_approved_at ? "Your temporary approval period has ended and your shop is paused while the FreshMade team reviews your account, shop details, and documents. You do not need to submit again; check your Account page for updates." : "Your shop is pending review. You can complete any outstanding approval checklist items below while it is reviewed."}</p>}
    {vendor.status === "active" && checklist?.complianceDueAt && <p className="vendor-note">{complianceExpired ? "New orders are paused until you upload your ID, front-facing selfie, and proof of account." : `Upload your ID, front-facing selfie, and proof of account by ${new Date(checklist.complianceDueAt).toLocaleDateString()} to keep accepting new orders.`} <Link href="/vendor/settings/profile">Upload identity documents</Link> · <Link href="/vendor/settings/bank">Upload bank proof</Link></p>}
    {error && <p role="alert" className="fm-snackbar fm-snackbar--error">{error}</p>}

    {showSetupChecklist && !readOnly && checklist && <div className="card vendor-setup">
      <div className="vendor-sec-h" style={{ margin: 0 }}><h3>{vendor.status === "pending_review" ? "Approval checklist" : "Finish setting up"}</h3><span style={{ fontWeight: 700, color: "var(--greendk)" }}>{doneCount} of {steps.length}</span></div>
      <div className="bar"><u style={{ width: `${(doneCount / steps.length) * 100}%` }} /></div>
      {steps.map(([label, done, href]) => <Link key={label} href={href} className={`vendor-step ${done ? "d" : ""}`}><span className="ck">{done ? "✓" : ""}</span><span><b>{label}</b></span><span className="go">›</span></Link>)}
      {showLegalAgreements && <div id="vendor-legal-agreements" className="vendor-legal-card">
        <h4>Legal Agreements &amp; Accountability</h4>
        <p>Read each full document in the box below before accepting. Your acceptance is saved to your vendor account.</p>
        <AgreementText document={vendorTerms} />
        <AgreementCheckbox id="vendor-terms-consent" checked={agreementDraft.agreedToVendorTerms} disabled={savingAgreement} onChange={(checked) => void updateAgreement("agreedToVendorTerms", checked)}>
          I agree to the Vendor Terms of Use and Platform Service Agreement. <a href="/vendor-terms" target="_blank" rel="noreferrer">Open the Vendor Terms of Use page</a>.
        </AgreementCheckbox>
        <AgreementText document={foodSafetyPolicy} />
        <AgreementCheckbox id="food-safety-consent" checked={agreementDraft.agreedToFoodSafety} disabled={savingAgreement} onChange={(checked) => void updateAgreement("agreedToFoodSafety", checked)}>
          I certify that I adhere to the Food Safety, Hygiene, and Consumer Accountability Standards. <a href="/food-safety" target="_blank" rel="noreferrer">Open the Food Safety Policy page</a>.
        </AgreementCheckbox>
        {savingAgreement && <p className="vendor-legal-saving" role="status">Saving your agreement…</p>}
      </div>}
      {vendor.status === "draft" && <button className="btn btn-primary" aria-busy={submitting} style={{ width: "100%", marginTop: 14 }} onClick={() => void submitForReview()} disabled={!complete || submitting || savingAgreement}>{submitting ? "Submitting…" : "Complete setup and get temporary approval"}</button>}
      {vendor.status === "pending_review" && complete && !savingAgreement && <p className="vendor-note">Your checklist is complete. FreshMade can finish reviewing your shop.</p>}
    </div>}

    {["active", "suspended", "revoked"].includes(vendor.status) && showLegalAgreements && <div id="vendor-legal-agreements" className="card vendor-setup vendor-legal-card">
      <h3>Legal Agreements &amp; Accountability</h3>
      <p>Read each full document in the box below before accepting. Your acceptance is saved to your vendor account.</p>
      <AgreementText document={vendorTerms} />
      <AgreementCheckbox id="vendor-terms-consent-active" checked={agreementDraft.agreedToVendorTerms} disabled={savingAgreement} onChange={(checked) => void updateAgreement("agreedToVendorTerms", checked)}>
        I agree to the Vendor Terms of Use and Platform Service Agreement. <a href="/vendor-terms" target="_blank" rel="noreferrer">Open the Vendor Terms of Use page</a>.
      </AgreementCheckbox>
      <AgreementText document={foodSafetyPolicy} />
      <AgreementCheckbox id="food-safety-consent-active" checked={agreementDraft.agreedToFoodSafety} disabled={savingAgreement} onChange={(checked) => void updateAgreement("agreedToFoodSafety", checked)}>
        I certify that I adhere to the Food Safety, Hygiene, and Consumer Accountability Standards. <a href="/food-safety" target="_blank" rel="noreferrer">Open the Food Safety Policy page</a>.
      </AgreementCheckbox>
      {savingAgreement && <p className="vendor-legal-saving" role="status">Saving your agreement…</p>}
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