"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { zar } from "@/lib/money";
import { foodSafetyPolicy, vendorTerms, type VendorLegalDocument } from "@/lib/vendor-legal-documents";
import { DAILY_STOCK_RESET_TIME } from "@/lib/daily-stock";
import { vendorMenuSetupStep } from "@/lib/vendor-menu-policy";
import { Loader } from "@/components/ui/loader";
import { VendorOrdersBoard, type VendorDemoOrder } from "./orders-board";
import { publicAppUrl } from "@/lib/public-app-url";
import { vendorSubscriptionState } from "@/lib/vendor-subscription-status";

type Vendor = {
  business_name: string;
  status: string;
  department?: string;
  status_reason?: string | null;
  is_checked_in: boolean;
  is_demo?: boolean;
  proxy_approved_at?: string | null;
  orders_paused?: boolean;
  subscription_plan?: "trial" | "daily" | "weekly";
  subscription_ends_at?: string;
  is_store_active?: boolean;
};
type Checklist = {
  items: boolean;
  canManageManualMenu: boolean;
  canManageLivestockMenu: boolean;
  hours: boolean;
  location: boolean;
  bank: boolean;
  idDocument: boolean;
  selfie: boolean;
  bankProof: boolean;
  onlyPayShap?: boolean;
  complianceDueAt: string | null;
  agreedToVendorTerms: boolean;
  agreedToFoodSafety: boolean;
  legalSignatureTimestamp: string | null;
  legalAcceptanceSelfieCapturedAt: string | null;
};
type DailyStockStatus = { requiresDailyStock: boolean; stockConfirmedForCurrentCycle: boolean };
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

async function hashLegalDocument(document: VendorLegalDocument) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(document)));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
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
  const [showSelfieCamera, setShowSelfieCamera] = useState(false);
  const [selfieConsent, setSelfieConsent] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [message, setMessage] = useState("");
  const [dailyStockStatus, setDailyStockStatus] = useState<DailyStockStatus | null>(null);
  const [orderLoad, setOrderLoad] = useState<OrderLoad | null>(null);
  const cameraRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (readOnly) return;
    let active = true;
    const refresh = async () => {
      try {
        const response = await fetch("/api/vendor/dashboard", { cache: "no-store" });
        const body = await response.json().catch(() => null) as {
          error?: string;
          completeness?: Checklist;
          vendor?: Vendor;
          orderLoad?: OrderLoad;
          dailyStockStatus?: DailyStockStatus;
        } | null;
        if (!response.ok) throw new Error(body?.error ?? `Could not load shop status (HTTP ${response.status}).`);
        if (!body?.vendor || !body.completeness) throw new Error("The shop-status response was incomplete.");
        if (!active) return;
        setError("");
        setVendor(body.vendor);
        if (body.orderLoad) setOrderLoad(body.orderLoad);
        if (body.dailyStockStatus) setDailyStockStatus(body.dailyStockStatus);
        setChecklist(body.completeness);
        if (!showSelfieCamera) {
          setAgreementDraft({
            agreedToVendorTerms: body.completeness.agreedToVendorTerms,
            agreedToFoodSafety: body.completeness.agreedToFoodSafety,
          });
        }
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : "Could not load shop status.");
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 15000);
    return () => { active = false; window.clearInterval(timer); };
  }, [readOnly, showSelfieCamera]);

  useEffect(() => {
    if (!showSelfieCamera || !selfieConsent) return;
    let active = true;
    let stream: MediaStream | null = null;
    const videoElement = cameraRef.current;
    setCameraReady(false);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("This browser cannot access a camera. Allow camera access in a supported browser to record your agreements.");
      return () => { active = false; };
    }
    void navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "user" } }, audio: false })
      .then((cameraStream) => {
        if (!active) {
          cameraStream.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = cameraStream;
        if (!videoElement) throw new Error("The camera preview could not be opened.");
        videoElement.srcObject = cameraStream;
        void videoElement.play().catch((reason: unknown) => {
          if (active) setError(reason instanceof Error ? reason.message : "Could not start the camera preview.");
        });
      })
      .catch((reason: unknown) => {
        if (active) {
          setError(reason instanceof Error && reason.name === "NotAllowedError"
            ? "Camera permission is required to record your agreements. Your agreements have not been saved."
            : reason instanceof Error ? reason.message : "Could not open your camera. Your agreements have not been saved.");
        }
      });
    return () => {
      active = false;
      stream?.getTracks().forEach((track) => track.stop());
      if (videoElement) videoElement.srcObject = null;
      setCameraReady(false);
    };
  }, [showSelfieCamera, selfieConsent]);

  async function updateAgreement(key: "agreedToVendorTerms" | "agreedToFoodSafety", checked: boolean) {
    if (savingAgreement || !checklist) return;
    const next = { ...agreementDraft, [key]: checked };
    setAgreementDraft(next);
    setError("");
    setMessage("");
    if (next.agreedToVendorTerms && next.agreedToFoodSafety) {
      setShowSelfieCamera(true);
      return;
    }
    setSavingAgreement(true);
    try {
      const response = await fetch("/api/vendor/dashboard", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "legal_agreements", ...next }),
      });
      const body = await response.json() as { error?: string; completeness?: Pick<Checklist, "agreedToVendorTerms" | "agreedToFoodSafety" | "legalSignatureTimestamp" | "legalAcceptanceSelfieCapturedAt"> };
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

  function openSelfieCamera() {
    setError("");
    setMessage("");
    setSelfieConsent(false);
    setShowSelfieCamera(true);
  }

  async function captureAndAcceptAgreements() {
    if (!selfieConsent) {
      setError("Consent to the selfie capture before continuing.");
      return;
    }
    const video = cameraRef.current;
    if (!video || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || !video.videoWidth || !video.videoHeight) {
      setError("Wait for the camera preview before taking your selfie.");
      return;
    }
    setSavingAgreement(true);
    setError("");
    setMessage("");
    try {
      const canvas = document.createElement("canvas");
      const maxDimension = 1440;
      const scale = Math.min(1, maxDimension / Math.max(video.videoWidth, video.videoHeight));
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Could not prepare your selfie. Please try again.");
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
      if (!blob) throw new Error("Could not capture your selfie. Please try again.");
      const formData = new FormData();
      formData.set("action", "legal_agreements");
      formData.set("agreedToVendorTerms", "true");
      formData.set("agreedToFoodSafety", "true");
      formData.set("selfieConsent", "true");
      formData.set("selfie", new File([blob], "vendor-agreement-selfie.jpg", { type: "image/jpeg" }));
      formData.set("vendorTermsSha256", await hashLegalDocument(vendorTerms));
      formData.set("foodSafetySha256", await hashLegalDocument(foodSafetyPolicy));
      const response = await fetch("/api/vendor/dashboard", { method: "POST", body: formData });
      const body = await response.json() as {
        error?: string;
        completeness?: Pick<Checklist, "agreedToVendorTerms" | "agreedToFoodSafety" | "legalSignatureTimestamp" | "legalAcceptanceSelfieCapturedAt">;
      };
      if (!response.ok || !body.completeness?.legalSignatureTimestamp || !body.completeness.legalAcceptanceSelfieCapturedAt) {
        throw new Error(body.error ?? "Could not record your agreements and selfie.");
      }
      setAgreementDraft({ agreedToVendorTerms: true, agreedToFoodSafety: true });
      setChecklist((current) => current ? { ...current, ...body.completeness } : current);
      setShowSelfieCamera(false);
      setMessage(`Agreements recorded with a timestamp and selfie at ${new Date(body.completeness.legalSignatureTimestamp).toLocaleString()}.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not record your agreements and selfie.");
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

  const legalEvidenceRequired = !vendor.is_demo
    && ["draft", "pending_review", "proxy_approved", "suspended", "revoked", "rejected"].includes(vendor.status);
  const legalAgreementsComplete = vendor.is_demo || Boolean(
    agreementDraft.agreedToVendorTerms
    && agreementDraft.agreedToFoodSafety
    && checklist?.legalSignatureTimestamp
    && (!legalEvidenceRequired || checklist.legalAcceptanceSelfieCapturedAt),
  );
  const retakingSelfie = Boolean(checklist?.legalSignatureTimestamp && checklist.legalAcceptanceSelfieCapturedAt);
  const menuSetupStep = vendorMenuSetupStep(
    checklist?.items ?? false,
    checklist?.canManageManualMenu ?? true,
    checklist?.canManageLivestockMenu ?? false,
  );
  const steps: [string, boolean, string][] = checklist ? [
    [menuSetupStep.label, checklist.items, menuSetupStep.href],
    ["Opening hours", checklist.hours, "/vendor/settings/hours"],
    ["Confirmed location pin", checklist.location, "/vendor/settings/location"],
    ...(checklist.onlyPayShap ? [] : [
      ["Bank details", checklist.bank, "/vendor/settings/bank"] as [string, boolean, string],
      ["Proof of account", checklist.bankProof, "/vendor/settings/bank"] as [string, boolean, string],
    ]),
    ["Government ID", checklist.idDocument, "/vendor/settings/profile"],
    ["Front-facing selfie", checklist.selfie, "/vendor/settings/profile"],
    ["Legal Agreements & Accountability", legalAgreementsComplete, "#vendor-legal-agreements"],
  ] : [];
  const doneCount = steps.filter((s) => s[1]).length;
  const complete = steps.length > 0 && doneCount === steps.length;
  const complianceExpired = Boolean(checklist?.complianceDueAt && Date.parse(checklist.complianceDueAt) <= Date.now());
  const showSetupChecklist = vendor.status === "draft" || vendor.status === "pending_review";
  const proxyReviewDeadline = vendor.proxy_approved_at
    ? new Date(Date.parse(vendor.proxy_approved_at) + 7 * 24 * 60 * 60 * 1000)
    : null;
  const proxyApprovalExpired = vendor.status === "proxy_approved"
    && (!proxyReviewDeadline || Number.isNaN(proxyReviewDeadline.getTime()) || proxyReviewDeadline.getTime() <= Date.now());
  const canOpenShop = vendor.status === "active" || (vendor.status === "proxy_approved" && !proxyApprovalExpired);
  const showLegalAgreements = !readOnly && !vendor.is_demo && checklist && (
    showSetupChecklist
    || (["active", "proxy_approved", "suspended", "revoked", "rejected"].includes(vendor.status) && !legalAgreementsComplete)
  );
  const shopIsOpen = vendor.is_checked_in && (
    readOnly || ((vendor.status === "active" || (vendor.status === "proxy_approved" && !proxyApprovalExpired))
      && legalAgreementsComplete && dailyStockStatus !== null
      && (!dailyStockStatus.requiresDailyStock || dailyStockStatus.stockConfirmedForCurrentCycle))
  );
  const stockConfirmationRequired = Boolean(
    dailyStockStatus?.requiresDailyStock && !dailyStockStatus.stockConfirmedForCurrentCycle,
  );
  const first = vendor.business_name.split(" ")[0].replace(/['’]s$/, "");
  const subscriptionState = vendorSubscriptionState(vendor.subscription_plan, vendor.subscription_ends_at, Boolean(vendor.is_store_active));
  const subscriptionExpired = subscriptionState === "expired";
  const subscriptionStatusLabel = subscriptionState === "expired"
    ? "Past Due"
    : subscriptionState === "trial"
      ? "Trial"
      : subscriptionState === "paused"
        ? "Paused"
        : "Active";
  const subscriptionDateLabel = subscriptionState === "expired"
    ? "Ended"
    : vendor.subscription_plan === "trial" ? "Trial ends" : "Renews";
  const subscriptionPlan = vendor.subscription_plan === "daily"
    ? "Daily"
    : vendor.subscription_plan === "weekly"
      ? "Weekly"
      : "7-Day Free Trial";

  return <main className="vendor-page vendor-home">
    <h1>{greet()}, {first}</h1>
    <p className="vendor-sub">{vendor.business_name} · {vendor.status === "active" ? "Verified shop" : vendor.status === "proxy_approved" ? "Temporarily approved" : <span style={{ textTransform: "capitalize" }}>{vendor.status.replaceAll("_", " ")}</span>}</p>
    {["suspended", "revoked", "rejected"].includes(vendor.status) && <p className="vendor-note" role="status">{vendor.status === "rejected" ? "Fetcha did not approve this vendor application." : vendor.status === "revoked" ? "Your vendor account has been revoked." : "Your vendor account is suspended."}{vendor.status_reason ? ` Reason: ${vendor.status_reason}` : ""} Contact Fetcha support if you need help.</p>}
    {subscriptionExpired && <p className="vendor-note" role="status">Your subscription has expired. Renew your Daily (R35) or Weekly (R180) plan to reopen your store to customers.</p>}

    <section className="card vendor-subscription-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><small className="vendor-page-kicker">Subscription &amp; Billing</small><h2 className="mt-1 text-xl font-black">{subscriptionPlan}</h2><p className="mt-1 text-sm text-[var(--text-2)]">{subscriptionStatusLabel} · {vendor.subscription_ends_at ? `${subscriptionDateLabel} ${new Date(vendor.subscription_ends_at).toLocaleDateString("en-ZA")}` : "No renewal date"}</p></div>
        <Link className="btn btn-primary" href="/vendor/subscriptions">Manage plan</Link>
      </div>
    </section>

    <div className="card vendor-openc">
      <div className="t"><b>{shopIsOpen ? "You are taking orders" : "You are closed"}</b><small>{shopIsOpen ? "Customers can order from you now" : "Customers cannot order until you open"}</small></div>
      {!readOnly && <button type="button" className="vendor-sw" role="switch" aria-busy={updatingShopStatus} aria-checked={shopIsOpen} aria-label={shopIsOpen ? "Close shop to new orders" : "Open shop to orders"} disabled={updatingShopStatus || savingAgreement || dailyStockStatus === null || stockConfirmationRequired || (!shopIsOpen && (!legalAgreementsComplete || !canOpenShop))} onClick={() => void toggle(!shopIsOpen)} />}
    </div>
    {!readOnly && canOpenShop && <div className="card vendor-openc">
      <div className="t"><b>{vendor.orders_paused ? "Orders are paused" : "Order pause"}</b><small>{vendor.orders_paused ? "Customers cannot place orders until you resume" : "Pause new customer orders without checking out of your shop"}</small></div>
      <button type="button" className="vendor-sw" role="switch" aria-busy={updatingShopStatus} aria-checked={Boolean(vendor.orders_paused)} aria-label={vendor.orders_paused ? "Resume orders" : "Pause orders"} disabled={updatingShopStatus} onClick={() => void togglePause(!vendor.orders_paused)} />
    </div>}
    {orderLoad?.highVolume && !vendor.orders_paused && <p className="vendor-note" role="status">High order volume: {orderLoad.activeOrders} incoming or active orders. Automatic acceptance pauses at your configured threshold; queued orders remain first in, first out.</p>}
    {orderLoad?.capacityReached && <p className="vendor-note" role="status">Your active-order limit has been reached. Customers can order again when an order is marked ready.</p>}
    {!readOnly && ["active", "suspended", "revoked"].includes(vendor.status) && !legalAgreementsComplete && <p className="vendor-note" role="status">{vendor.status === "active" ? "Your shop is closed until you accept both required legal agreements below." : "Accept both required legal agreements below before your account can be reinstated."}</p>}
    {!readOnly && dailyStockStatus?.requiresDailyStock && <Link
      href="/vendor/inventory"
      className={`card mt-4 flex items-center justify-between gap-4 p-4 no-underline ${stockConfirmationRequired ? "border-red-300 bg-red-50" : ""}`}
      aria-label={stockConfirmationRequired ? "Daily stock confirmation is required. Update stock now." : "Stock is confirmed for this daily cycle. Manage stock."}
      aria-live="polite"
    >
      <div>
        <strong className="block font-bold">{stockConfirmationRequired ? "Daily stock confirmation required" : "Stock confirmed for this cycle"}</strong>
        <p className="mt-1 text-sm text-[var(--text-2)]">{stockConfirmationRequired
          ? "Update every item and save before reopening your shop."
          : `Your next confirmation is due at ${DAILY_STOCK_RESET_TIME} SAST.`}</p>
      </div>
      <span className="shrink-0 text-sm font-bold">{stockConfirmationRequired ? "Update stock →" : "Manage stock →"}</span>
    </Link>}

    <div className="vendor-hero">
      <small>AVAILABLE BALANCE</small>
      <div className="big">{zar(wallet?.available_cents ?? 0)}</div>
      <div className="row"><div><b>{zar(wallet?.pending_cents ?? 0)}</b><span>Pending</span></div><div><b>{readOnly ? initialOrders.length : <Link href="/vendor/orders">Open</Link>}</b><span>Today’s orders</span></div></div>
    </div>

    {vendor.is_demo && <p className="vendor-note">{readOnly ? "This is a public, read-only preview using fictional sample data. Sign in with the owner's WhatsApp number to manage the shop." : "Demo workspace: sample orders and trends are fictional. Menu edits are saved, but demo sales do not create withdrawable funds."}</p>}
    {vendor.status === "proxy_approved" && !readOnly && !proxyApprovalExpired && <p className="vendor-note" role="status">Your shop has temporary approval while the Fetcha team reviews your documents and business details. You can open your shop during this period. Please check your Account page; this temporary approval ends {proxyReviewDeadline?.toLocaleString()}. Orders pause automatically if review is still pending then.</p>}
    {vendor.status === "proxy_approved" && !readOnly && proxyApprovalExpired && <p className="vendor-note" role="status">Your 7-day temporary approval period has ended, so your shop is paused while the Fetcha team reviews your account, shop details, and documents. You do not need to submit again; check your Account page for updates.</p>}
    {vendor.status === "pending_review" && !readOnly && <p className="vendor-note" role="status">{vendor.proxy_approved_at ? "Your temporary approval period has ended and your shop is paused while the Fetcha team reviews your account, shop details, and documents. You do not need to submit again; check your Account page for updates." : "Your shop is pending review. You can complete any outstanding approval checklist items below while it is reviewed."}</p>}
    {vendor.status === "active" && checklist?.complianceDueAt && <p className="vendor-note">{checklist.onlyPayShap
      ? complianceExpired
        ? "New orders are paused until you upload your ID and front-facing selfie."
        : `Upload your ID and front-facing selfie by ${new Date(checklist.complianceDueAt).toLocaleDateString()} to keep accepting new orders.`
      : complianceExpired
        ? "New orders are paused until you upload your ID, front-facing selfie, and proof of account."
        : `Upload your ID, front-facing selfie, and proof of account by ${new Date(checklist.complianceDueAt).toLocaleDateString()} to keep accepting new orders.`}
      {" "}<Link href="/vendor/settings/profile">Upload identity documents</Link>
      {!checklist.onlyPayShap && <> · <Link href="/vendor/settings/bank">Upload bank proof</Link></>}
    </p>}
    {error && !showSelfieCamera && <p role="alert" className="fm-snackbar fm-snackbar--error">{error}</p>}
    {message && <p role="status" className="fm-snackbar fm-snackbar--success">{message}</p>}

    {showSetupChecklist && !readOnly && checklist && <div className="card vendor-setup">
      <div className="vendor-sec-h" style={{ margin: 0 }}><h3>{vendor.status === "pending_review" ? "Approval checklist" : "Finish setting up"}</h3><span style={{ fontWeight: 700, color: "var(--greendk)" }}>{doneCount} of {steps.length}</span></div>
      <div className="bar"><u style={{ width: `${(doneCount / steps.length) * 100}%` }} /></div>
      {steps.map(([label, done, href]) => <Link key={label} href={href} className={`vendor-step ${done ? "d" : ""}`}><span className="ck">{done ? "✓" : ""}</span><span><b>{label}</b></span><span className="go">›</span></Link>)}
      {showLegalAgreements && <div id="vendor-legal-agreements" className="vendor-legal-card">
        <h4>Legal Agreements &amp; Accountability</h4>
        <p>Read each full document before accepting. We record the document versions and acceptance time. Your agreement is not saved until you capture a fresh selfie.</p>
        <AgreementText document={vendorTerms} />
        <AgreementCheckbox id="vendor-terms-consent" checked={agreementDraft.agreedToVendorTerms} disabled={savingAgreement || showSelfieCamera} onChange={(checked) => void updateAgreement("agreedToVendorTerms", checked)}>
          I agree to the Vendor Terms of Use and Platform Service Agreement. <a href={publicAppUrl("/#/terms")} target="_blank" rel="noreferrer">Open the Vendor Terms of Use page</a>.
        </AgreementCheckbox>
        <AgreementText document={foodSafetyPolicy} />
        <AgreementCheckbox id="food-safety-consent" checked={agreementDraft.agreedToFoodSafety} disabled={savingAgreement || showSelfieCamera} onChange={(checked) => void updateAgreement("agreedToFoodSafety", checked)}>
          I certify that I adhere to the Food Safety, Hygiene, and Consumer Accountability Standards. <a href="/food-safety" target="_blank" rel="noreferrer">Open the Food Safety Policy page</a>.
        </AgreementCheckbox>
        {savingAgreement && <Loader size={24} label="Saving your agreement…" className="vendor-legal-saving" />}
      </div>}
      {vendor.status === "draft" && <button className="btn btn-primary" aria-busy={submitting} style={{ width: "100%", marginTop: 14 }} onClick={() => void submitForReview()} disabled={!complete || submitting || savingAgreement}>{submitting ? "Submitting…" : "Complete setup and get temporary approval"}</button>}
      {vendor.status === "pending_review" && complete && !savingAgreement && <p className="vendor-note">Your checklist is complete. Fetcha can finish reviewing your shop.</p>}
    </div>}

    {["active", "suspended", "revoked"].includes(vendor.status) && showLegalAgreements && <div id="vendor-legal-agreements" className="card vendor-setup vendor-legal-card">
      <h3>Legal Agreements &amp; Accountability</h3>
      <p>Read each full document before accepting. We record the document versions and acceptance time. Your agreement is not saved until you capture a fresh selfie.</p>
      <AgreementText document={vendorTerms} />
      <AgreementCheckbox id="vendor-terms-consent-active" checked={agreementDraft.agreedToVendorTerms} disabled={savingAgreement || showSelfieCamera} onChange={(checked) => void updateAgreement("agreedToVendorTerms", checked)}>
        I agree to the Vendor Terms of Use and Platform Service Agreement. <a href={publicAppUrl("/#/terms")} target="_blank" rel="noreferrer">Open the Vendor Terms of Use page</a>.
      </AgreementCheckbox>
      <AgreementText document={foodSafetyPolicy} />
      <AgreementCheckbox id="food-safety-consent-active" checked={agreementDraft.agreedToFoodSafety} disabled={savingAgreement || showSelfieCamera} onChange={(checked) => void updateAgreement("agreedToFoodSafety", checked)}>
        I certify that I adhere to the Food Safety, Hygiene, and Consumer Accountability Standards. <a href="/food-safety" target="_blank" rel="noreferrer">Open the Food Safety Policy page</a>.
      </AgreementCheckbox>
      {savingAgreement && <Loader size={24} label="Saving your agreement…" className="vendor-legal-saving" />}
    </div>}
    {!readOnly && agreementDraft.agreedToVendorTerms && agreementDraft.agreedToFoodSafety && !legalAgreementsComplete && !showSelfieCamera && <div className="vendor-note" role="status">
      {checklist?.legalSignatureTimestamp
        ? "A selfie for the current agreement versions is missing. Capture one before submitting or reinstating."
        : "Your agreements are not yet recorded. Camera access and a selfie are required before you can submit."}
      <button type="button" className="vendor-selfie-action" onClick={openSelfieCamera}>Capture selfie to finish</button>
    </div>}
    {!readOnly && legalAgreementsComplete && checklist?.legalAcceptanceSelfieCapturedAt && <div className="vendor-note vendor-selfie-record">
      <span>Agreement selfie recorded {new Date(checklist.legalAcceptanceSelfieCapturedAt).toLocaleString()}.</span>
      <button type="button" className="vendor-selfie-action" disabled={savingAgreement} onClick={openSelfieCamera}>Retake selfie</button>
    </div>}
    {showSelfieCamera && <div className="vendor-selfie-backdrop" onKeyDown={(event) => { if (event.key === "Escape" && !savingAgreement) setShowSelfieCamera(false); }}>
      <section className="vendor-selfie-dialog" role="dialog" aria-modal="true" aria-labelledby="vendor-selfie-title">
        <h2 id="vendor-selfie-title">Capture your agreement selfie</h2>
        <p>The camera is used only for this photo. It is stored privately for authorized Fetcha reviewers alongside the server-recorded time and exact versions of the agreements. Your agreements will not be recorded unless the photo is captured and uploaded.</p>
        <label className="vendor-selfie-consent">
          <input type="checkbox" required checked={selfieConsent} disabled={savingAgreement} onChange={(event) => { setError(""); setSelfieConsent(event.target.checked); }} />
          <span>I consent to Fetcha capturing and storing this selfie with my agreement record for vendor verification. See the <Link href={publicAppUrl("/#/privacy/vendors")} target="_blank" rel="noreferrer">vendor privacy notice</Link>.</span>
        </label>
        {selfieConsent && !cameraReady && <Loader size={28} label="Waiting for camera permission and preview…" className="vendor-legal-saving" />}
        {error && <p role="alert" className="fm-snackbar fm-snackbar--error">{error}</p>}
        <video ref={cameraRef} className="vendor-selfie-preview" autoPlay playsInline muted aria-label="Live selfie camera preview" onCanPlay={() => setCameraReady(true)} />
        <div className="vendor-selfie-actions">
          <button type="button" className="btn btn-primary" disabled={!cameraReady || savingAgreement} aria-busy={savingAgreement} onClick={() => void captureAndAcceptAgreements()}>
            {savingAgreement ? "Saving selfie and agreements…" : retakingSelfie ? "Capture and save new selfie" : "Capture and accept"}
          </button>
          <button type="button" className="btn btn-secondary" disabled={savingAgreement} onClick={() => setShowSelfieCamera(false)}>Cancel</button>
        </div>
      </section>
    </div>}

    {!readOnly && <div className="vendor-qa">
      <Link href={checklist?.canManageManualMenu || checklist?.canManageLivestockMenu ? "/vendor/menu/new" : "/vendor/menu/catalogue"}><span className="qi">+</span>{checklist?.canManageLivestockMenu ? "Add live stock listing" : checklist?.canManageManualMenu ? "Add item" : "Add catalogue product"}</Link>
      {vendor.department === "gardens_local_market" && <Link href="/vendor/fresh-market"><span className="qi">🥬</span>Fresh market listings</Link>}
      {checklist && <Link href="/vendor/promotions"><span className="qi">%</span>{checklist.canManageManualMenu ? "New promo" : "Shop visibility"}</Link>}
      <Link href="/vendor/share"><span className="qi">↗</span>Share shop</Link>
    </div>}

    <section className="vendor-sec">
      <div className="vendor-sec-h"><h2>Live orders</h2>{!readOnly && <Link href="/vendor/orders">All orders</Link>}</div>
      <VendorOrdersBoard readOnly={readOnly} initialOrders={initialOrders} vendorDepartment={vendor.department} />
    </section>

    <section className="vendor-sec">
      <div className="vendor-sec-h"><h2>Wallet</h2><Link href="/vendor/wallet">Open wallet</Link></div>
      <div className="vendor-two"><div className="card vendor-kpi"><small>Available</small><b>{zar(wallet?.available_cents ?? 0)}</b></div><div className="card vendor-kpi"><small>Pending</small><b>{zar(wallet?.pending_cents ?? 0)}</b></div></div>
    </section>
  </main>;
}