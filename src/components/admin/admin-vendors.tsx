"use client";

import { useEffect, useState } from "react";

type Vendor = { id: string; business_name: string; status: string; whatsapp_e164: string; categories?: { name: string } | null; vendor_private?: { location_confirmed_at: string | null; bank_name: string | null } | null };
export function AdminVendors() {
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [error, setError] = useState("");
  const reload = () => fetch("/api/admin/vendors").then(async (response) => {
    const body = await response.json() as { vendors?: Vendor[]; error?: string };
    if (!response.ok) throw new Error(body.error ?? "Could not load vendors.");
    setVendors(body.vendors ?? []);
  }).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not load vendors."));
  useEffect(() => { void reload(); }, []);
  async function act(vendorId: string, action: string) {
    const response = await fetch("/api/admin/vendors", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ vendorId, action }) });
    const result = await response.json() as { error?: string };
    if (!response.ok) setError(result.error ?? "Could not update vendor.");
    else await reload();
  }
  return <section>{error && <p role="alert" className="mb-4 rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]">{error}</p>}<div className="space-y-3">{vendors.map((vendor) => <article key={vendor.id} className="card flex flex-wrap items-center justify-between gap-4 p-4"><div><h2 className="font-bold">{vendor.business_name}</h2><p className="text-sm text-[var(--text-2)]">{vendor.categories?.name ?? "No category"} · {vendor.whatsapp_e164}</p><p className="mt-1 text-xs capitalize text-[var(--muted)]">{vendor.status.replace("_", " ")} · pin {vendor.vendor_private?.location_confirmed_at ? "confirmed" : "missing"}</p></div><div className="flex gap-2">{vendor.status === "pending_review" && <button className="btn btn-primary" onClick={() => void act(vendor.id, "approve")}>Approve</button>}{vendor.status !== "suspended" && <button className="btn btn-secondary" onClick={() => void act(vendor.id, "suspend")}>Suspend</button>}</div></article>)}</div></section>;
}
