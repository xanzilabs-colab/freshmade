"use client";

import { useEffect, useState } from "react";

type Vendor = {
  id: string;
  business_name: string;
  status: string;
  whatsapp_e164: string;
  compliance_documents_due_at: string | null;
  categories?: { name: string } | null;
  vendor_private?: {
    location_confirmed_at: string | null;
    bank_name: string | null;
    hasIdDocument: boolean;
    hasSelfie: boolean;
    hasBankProof: boolean;
  } | null;
};
type DocumentLinks = { idDocumentUrl: string | null; selfieUrl: string | null; bankProofUrl: string | null };

export function AdminVendors() {
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [documents, setDocuments] = useState<Record<string, DocumentLinks>>({});
  const [error, setError] = useState("");
  const [loadingDocuments, setLoadingDocuments] = useState<string | null>(null);

  const reload = () => fetch("/api/admin/vendors").then(async (response) => {
    const body = await response.json() as { vendors?: Vendor[]; error?: string };
    if (!response.ok) throw new Error(body.error ?? "Could not load vendors.");
    setVendors(body.vendors ?? []);
  }).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not load vendors."));

  useEffect(() => { void reload(); }, []);

  async function act(vendorId: string, action: "approve" | "suspend" | "return_to_draft") {
    setError("");
    const response = await fetch("/api/admin/vendors", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ vendorId, action }) });
    const result = await response.json() as { error?: string };
    if (!response.ok) setError(result.error ?? "Could not update vendor.");
    else await reload();
  }

  async function loadDocuments(vendorId: string) {
    setError("");
    setLoadingDocuments(vendorId);
    try {
      const response = await fetch(`/api/admin/vendors/${vendorId}/documents`, { cache: "no-store" });
      const result = await response.json() as DocumentLinks & { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not load verification documents.");
      setDocuments((current) => ({ ...current, [vendorId]: result }));
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not load verification documents."); }
    finally { setLoadingDocuments(null); }
  }

  return <section>
    {error && <p role="alert" className="mb-4 rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]">{error}</p>}
    <div className="space-y-3">{vendors.map((vendor) => {
      const privateDetails = vendor.vendor_private;
      const hasAllDocuments = Boolean(privateDetails?.hasIdDocument && privateDetails.hasSelfie && privateDetails.hasBankProof);
      const hasAnyDocuments = Boolean(privateDetails?.hasIdDocument || privateDetails?.hasSelfie || privateDetails?.hasBankProof);
      const links = documents[vendor.id];
      return <article key={vendor.id} className="card flex flex-wrap items-center justify-between gap-4 p-4">
        <div>
          <h2 className="font-bold">{vendor.business_name}</h2>
          <p className="text-sm text-[var(--text-2)]">{vendor.categories?.name ?? "No category"} · {vendor.whatsapp_e164}</p>
          <p className="mt-1 text-xs capitalize text-[var(--muted)]">{vendor.status.replace("_", " ")} · pin {privateDetails?.location_confirmed_at ? "confirmed" : "missing"}</p>
          <p className="mt-1 text-xs text-[var(--muted)]">ID {privateDetails?.hasIdDocument ? "on file" : "missing"} · selfie {privateDetails?.hasSelfie ? "on file" : "missing"} · bank proof {privateDetails?.hasBankProof ? "on file" : "missing"}</p>
          {vendor.compliance_documents_due_at && <p className="mt-1 text-xs text-[var(--warn)]">Documents due {new Date(vendor.compliance_documents_due_at).toLocaleDateString()}</p>}
          {hasAnyDocuments && <div className="mt-2">
            <button type="button" className="text-sm font-bold text-[var(--primary-700)] underline" disabled={loadingDocuments === vendor.id} onClick={() => void loadDocuments(vendor.id)}>
              {loadingDocuments === vendor.id ? "Loading documents…" : "Review available documents"}
            </button>
            {links && <div className="mt-2 flex flex-wrap gap-3 text-sm">
              {links.idDocumentUrl && <a className="font-bold underline" href={links.idDocumentUrl} target="_blank" rel="noreferrer">ID document</a>}
              {links.selfieUrl && <a className="font-bold underline" href={links.selfieUrl} target="_blank" rel="noreferrer">Selfie</a>}
              {links.bankProofUrl && <a className="font-bold underline" href={links.bankProofUrl} target="_blank" rel="noreferrer">Proof of account</a>}
            </div>}
          </div>}
        </div>
        <div className="flex gap-2">
          {vendor.status === "pending_review" && <button className="btn btn-primary" disabled={!hasAllDocuments} onClick={() => void act(vendor.id, "approve")}>Approve</button>}
          {vendor.status !== "suspended" && <button className="btn btn-secondary" onClick={() => void act(vendor.id, "suspend")}>Suspend</button>}
        </div>
      </article>;
    })}</div>
  </section>;
}
