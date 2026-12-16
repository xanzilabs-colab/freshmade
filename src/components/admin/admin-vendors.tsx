"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { zar } from "@/lib/money";
import { Loader } from "@/components/ui/loader";

type VendorAction = "approve" | "suspend" | "revoke" | "reject" | "reinstate" | "return_to_draft";
type Vendor = {
  id: string;
  business_name: string;
  status: string;
  status_reason: string | null;
  platform_managed: boolean;
  proxy_approved_at: string | null;
  is_demo: boolean;
  agreed_to_vendor_terms: boolean;
  agreed_to_food_safety: boolean;
  legal_signature_timestamp: string | null;
  whatsapp_e164: string | null;
  created_at: string;
  compliance_documents_due_at: string | null;
  fee_plan: string;
  categories?: { name: string } | null;
  metrics: {
    order_count: number;
    completed_order_count: number;
    completion_rate: number;
    completed_sales_cents: number;
    recorded_fee_cents: number;
  };
  vendor_private?: {
    location_confirmed_at: string | null;
    bank_name: string | null;
    hasIdDocument: boolean;
    hasSelfie: boolean;
    hasBankProof: boolean;
  } | null;
};
type DocumentLinks = {
  idDocumentUrl: string | null;
  selfieUrl: string | null;
  bankProofUrl: string | null;
  legalAcceptanceSelfieUrl: string | null;
  legalAcceptedAt: string | null;
  legalSelfieCapturedAt: string | null;
  vendorTermsSha256: string | null;
  foodSafetySha256: string | null;
};
type Sort = "newest" | "name" | "orders" | "sales" | "completion";
type ReasonAction = "suspend" | "revoke" | "reject";

const vendorStatuses = ["all", "proxy_approved", "pending_review", "active", "suspended", "rejected", "revoked", "draft"] as const;
const feePlanLabels: Record<string, string> = { free: "Free", daily_pass: "Daily pass", commission: "Commission" };

export function AdminVendors() {
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [documents, setDocuments] = useState<Record<string, DocumentLinks>>({});
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadingDocuments, setLoadingDocuments] = useState<string | null>(null);
  const [acting, setActing] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<(typeof vendorStatuses)[number]>("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [sort, setSort] = useState<Sort>("newest");
  const [reasonTarget, setReasonTarget] = useState<{ vendorId: string; action: ReasonAction } | null>(null);
  const [reason, setReason] = useState("");

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/admin/vendors", { cache: "no-store" });
      const body = await response.json() as { vendors?: Vendor[]; error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not load vendors.");
      setVendors(body.vendors ?? []);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load vendors.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  const categories = useMemo(() => [...new Set(vendors.map((vendor) => vendor.categories?.name).filter((name): name is string => Boolean(name)))].sort(), [vendors]);
  const visibleVendors = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase();
    return vendors
      .filter((vendor) => statusFilter === "all" || vendor.status === statusFilter)
      .filter((vendor) => categoryFilter === "all" || vendor.categories?.name === categoryFilter)
      .filter((vendor) => !needle || [vendor.business_name, vendor.whatsapp_e164 ?? "", vendor.categories?.name ?? ""].some((value) => value.toLocaleLowerCase().includes(needle)))
      .sort((a, b) => {
        if (sort === "name") return a.business_name.localeCompare(b.business_name);
        if (sort === "orders") return b.metrics.order_count - a.metrics.order_count;
        if (sort === "sales") return b.metrics.completed_sales_cents - a.metrics.completed_sales_cents;
        if (sort === "completion") return b.metrics.completion_rate - a.metrics.completion_rate;
        return Date.parse(b.created_at) - Date.parse(a.created_at);
      });
  }, [vendors, search, statusFilter, categoryFilter, sort]);

  async function act(vendorId: string, action: VendorAction, actionReason?: string) {
    setError("");
    setActing(vendorId);
    try {
      const response = await fetch("/api/admin/vendors", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ vendorId, action, ...(actionReason ? { reason: actionReason } : {}) }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not update vendor.");
      setReasonTarget(null);
      setReason("");
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update vendor.");
    } finally {
      setActing(null);
    }
  }

  async function setPlatformManaged(vendorId: string, platformManaged: boolean) {
    setError("");
    setActing(vendorId);
    try {
      const response = await fetch("/api/admin/vendors", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ vendorId, action: "set_platform_managed", platformManaged }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not update managed-shop settings.");
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update managed-shop settings.");
    } finally {
      setActing(null);
    }
  }

  async function loadDocuments(vendorId: string) {
    setError("");
    setLoadingDocuments(vendorId);
    try {
      const response = await fetch(`/api/admin/vendors/${vendorId}/documents`, { cache: "no-store" });
      const result = await response.json() as DocumentLinks & { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not load verification documents.");
      setDocuments((current) => ({ ...current, [vendorId]: result }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load verification documents.");
    } finally {
      setLoadingDocuments(null);
    }
  }

  function requestReason(vendorId: string, action: ReasonAction) {
    setReasonTarget({ vendorId, action });
    setReason("");
  }

  return <section>
    <div className="card mb-5 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
      <label className="text-sm font-bold">Search vendors
        <input className="field mt-1" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name, category or phone" />
      </label>
      <label className="text-sm font-bold">Status
        <select className="field mt-1" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as (typeof vendorStatuses)[number])}>
          {vendorStatuses.map((status) => <option key={status} value={status}>{status === "all" ? "All statuses" : status.replaceAll("_", " ")}</option>)}
        </select>
      </label>
      <label className="text-sm font-bold">Category
        <select className="field mt-1" value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)}>
          <option value="all">All categories</option>
          {categories.map((category) => <option key={category} value={category}>{category}</option>)}
        </select>
      </label>
      <label className="text-sm font-bold">Sort by
        <select className="field mt-1" value={sort} onChange={(event) => setSort(event.target.value as Sort)}>
          <option value="newest">Newest</option>
          <option value="name">Business name</option>
          <option value="orders">Most orders</option>
          <option value="sales">Most completed sales</option>
          <option value="completion">Highest completion rate</option>
        </select>
      </label>
    </div>
    {error && <p role="alert" className="mb-4 rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]">{error}</p>}
    {loading ? <div className="card p-5"><Loader size={48} label="Loading vendors…" className="fm-loader--block" /></div> : visibleVendors.length === 0 ? <p className="card p-5 text-[var(--text-2)]">No vendors match these filters.</p> :
      <div className="space-y-3">{visibleVendors.map((vendor) => {
        const privateDetails = vendor.vendor_private;
        const hasAllDocuments = Boolean(privateDetails?.hasIdDocument && privateDetails.hasSelfie && privateDetails.hasBankProof);
        const hasAnyDocuments = Boolean(privateDetails?.hasIdDocument || privateDetails?.hasSelfie || privateDetails?.hasBankProof);
        const hasLegalAcceptance = vendor.is_demo || Boolean(vendor.agreed_to_vendor_terms && vendor.agreed_to_food_safety && vendor.legal_signature_timestamp);
        const proxyStarted = vendor.proxy_approved_at ? new Date(vendor.proxy_approved_at) : null;
        const proxyDeadline = proxyStarted ? new Date(proxyStarted.getTime() + 7 * 24 * 60 * 60 * 1000) : null;
        const links = documents[vendor.id];
        const isReasonTarget = reasonTarget?.vendorId === vendor.id;
        return <article key={vendor.id} className="card grid gap-4 p-4 lg:grid-cols-[1fr_auto] lg:items-start">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-bold">{vendor.business_name}</h2>
              <span className="rounded-full bg-[var(--bg)] px-3 py-1 text-xs font-bold capitalize">{vendor.status === "proxy_approved" ? "Proxy auto-approved" : vendor.status.replaceAll("_", " ")}</span>
              {vendor.is_demo && <span className="rounded-full bg-[var(--bg)] px-3 py-1 text-xs font-bold">Sample listing</span>}
              {vendor.platform_managed && <span className="rounded-full bg-[var(--primary-50)] px-3 py-1 text-xs font-bold text-[var(--primary-700)]">Platform managed</span>}
            </div>
            <p className="text-sm text-[var(--text-2)]">{vendor.categories?.name ?? "No category"} · {vendor.whatsapp_e164 ?? "WhatsApp not linked"}</p>
            <p className="mt-1 text-xs text-[var(--muted)]">Location pin {privateDetails?.location_confirmed_at ? "confirmed" : "missing"} · ID {privateDetails?.hasIdDocument ? "on file" : "missing"} · selfie {privateDetails?.hasSelfie ? "on file" : "missing"} · bank proof {privateDetails?.hasBankProof ? "on file" : "missing"}</p>
            <p className="mt-1 text-xs text-[var(--muted)]">Vendor terms {vendor.agreed_to_vendor_terms ? "accepted" : "not accepted"} · Food safety {vendor.agreed_to_food_safety ? "accepted" : "not accepted"}{vendor.legal_signature_timestamp ? ` · recorded ${new Date(vendor.legal_signature_timestamp).toLocaleString()}` : ""}</p>
            {proxyDeadline && proxyStarted && <p className="mt-2 rounded-lg bg-[var(--bg)] p-2 text-sm"><strong>Temporary proxy approval:</strong> {vendor.status === "proxy_approved" ? `review by ${proxyDeadline.toLocaleString()}; shop auto-pauses after 7 days if not finalized.` : vendor.status === "pending_review" ? "expired; shop is paused awaiting Fetcha review." : `started ${proxyStarted.toLocaleString()}.`}</p>}
            {vendor.status_reason && <p className="mt-2 rounded-lg bg-[var(--bg)] p-2 text-sm"><strong>Account decision:</strong> {vendor.status_reason}</p>}
            {vendor.compliance_documents_due_at && <p className="mt-1 text-xs text-[var(--warn)]">Documents due {new Date(vendor.compliance_documents_due_at).toLocaleDateString()}</p>}
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
              <p className="rounded-lg bg-[var(--bg)] p-2 text-xs"><strong className="block text-base">{vendor.metrics.order_count}</strong>All-time orders</p>
              <p className="rounded-lg bg-[var(--bg)] p-2 text-xs"><strong className="block text-base">{vendor.metrics.completed_order_count}</strong>Completed</p>
              <p className="rounded-lg bg-[var(--bg)] p-2 text-xs"><strong className="block text-base">{vendor.metrics.completion_rate}%</strong>Completion rate</p>
              <p className="rounded-lg bg-[var(--bg)] p-2 text-xs"><strong className="block text-base">{zar(vendor.metrics.completed_sales_cents)}</strong>Completed sales*</p>
              <p className="rounded-lg bg-[var(--bg)] p-2 text-xs"><strong className="block text-base">{zar(vendor.metrics.recorded_fee_cents)}</strong>Fee entries recorded</p>
            </div>
            <p className="mt-2 text-xs text-[var(--muted)]">Fee plan: {feePlanLabels[vendor.fee_plan] ?? vendor.fee_plan}. *Sales are completed order item totals after discounts; delivery and service fees are excluded. Fee entries show ledger records only. Sample listing history is excluded from performance totals.</p>
            {(hasAnyDocuments || hasLegalAcceptance) && <div className="mt-3">
              <button type="button" className="text-sm font-bold text-[var(--primary-700)] underline" aria-busy={loadingDocuments === vendor.id} data-loader={loadingDocuments === vendor.id ? "true" : undefined} disabled={loadingDocuments === vendor.id} onClick={() => void loadDocuments(vendor.id)}>
                {loadingDocuments === vendor.id ? <Loader size={22} label="Loading documents…" className="fm-loader--button" /> : "Review available documents"}
              </button>
              {links && <div className="mt-2 flex flex-wrap gap-3 text-sm">
                {links.idDocumentUrl && <a className="font-bold underline" href={links.idDocumentUrl} target="_blank" rel="noreferrer">ID document</a>}
                {links.selfieUrl && <a className="font-bold underline" href={links.selfieUrl} target="_blank" rel="noreferrer">Selfie</a>}
                {links.legalAcceptanceSelfieUrl && <a className="font-bold underline" href={links.legalAcceptanceSelfieUrl} target="_blank" rel="noreferrer">Agreement selfie</a>}
                {links.bankProofUrl && <a className="font-bold underline" href={links.bankProofUrl} target="_blank" rel="noreferrer">Proof of account</a>}
                {links.legalSelfieCapturedAt && <span className="text-xs text-[var(--muted)]">Agreement selfie captured {new Date(links.legalSelfieCapturedAt).toLocaleString()}</span>}
                {links.legalAcceptedAt && <span className="text-xs text-[var(--muted)]">Agreements accepted {new Date(links.legalAcceptedAt).toLocaleString()}</span>}
                {links.vendorTermsSha256 && <code className="w-full break-all text-xs">Vendor terms SHA-256: {links.vendorTermsSha256}</code>}
                {links.foodSafetySha256 && <code className="w-full break-all text-xs">Food safety SHA-256: {links.foodSafetySha256}</code>}
              </div>}
            </div>}
            {isReasonTarget && <form className="mt-3 rounded-xl border border-[var(--border)] p-3" onSubmit={(event) => { event.preventDefault(); if (reason.trim()) void act(vendor.id, reasonTarget.action, reason.trim()); }}>
              <label className="block text-sm font-bold" htmlFor={`vendor-reason-${vendor.id}`}>{reasonTarget.action === "suspend" ? "Reason for suspension" : reasonTarget.action === "reject" ? "Reason for rejecting this application" : "Reason for revocation"}</label>
              <textarea id={`vendor-reason-${vendor.id}`} className="field mt-1 min-h-20" maxLength={500} required value={reason} onChange={(event) => setReason(event.target.value)} />
              <div className="mt-2 flex gap-2">
                <button className="btn btn-primary" type="submit" disabled={!reason.trim() || acting === vendor.id}>{acting === vendor.id ? "Saving…" : "Confirm decision"}</button>
                <button className="btn btn-secondary" type="button" onClick={() => setReasonTarget(null)}>Cancel</button>
              </div>
            </form>}
          </div>
          <div className="flex flex-wrap gap-2 lg:justify-end">
            <button className="btn btn-secondary" disabled={acting === vendor.id} onClick={() => void setPlatformManaged(vendor.id, !vendor.platform_managed)}>
              {acting === vendor.id ? "Saving…" : vendor.platform_managed ? "Turn off managed handling" : "Manage orders in admin"}
            </button>
            {vendor.platform_managed && <Link className="btn btn-primary" href={`/admin/vendors/${vendor.id}/menu`}>Manage menu</Link>}
            {["proxy_approved", "pending_review"].includes(vendor.status) && <button className="btn btn-primary" disabled={!hasAllDocuments || !hasLegalAcceptance || acting === vendor.id} onClick={() => void act(vendor.id, "approve")}>{vendor.status === "proxy_approved" ? "Final approve" : "Approve"}</button>}
            {["proxy_approved", "pending_review"].includes(vendor.status) && <button className="btn btn-secondary" disabled={acting === vendor.id} onClick={() => requestReason(vendor.id, "reject")}>Reject</button>}
            {["active", "proxy_approved", "pending_review"].includes(vendor.status) && <>
              <button className="btn btn-secondary" disabled={acting === vendor.id} onClick={() => requestReason(vendor.id, "suspend")}>Suspend</button>
              <button className="btn btn-secondary" disabled={acting === vendor.id} onClick={() => requestReason(vendor.id, "revoke")}>Revoke</button>
            </>}
            {["suspended", "revoked", "rejected"].includes(vendor.status) && <button className="btn btn-primary" disabled={acting === vendor.id} onClick={() => void act(vendor.id, "reinstate")}>Reinstate</button>}
            {vendor.status === "pending_review" && <button className="btn btn-secondary" disabled={acting === vendor.id} onClick={() => void act(vendor.id, "return_to_draft")}>Return to draft</button>}
          </div>
        </article>;
      })}</div>}
  </section>;
}
