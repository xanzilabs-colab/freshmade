"use client";

import { useEffect, useState } from "react";
import { zar } from "@/lib/money";

type Settings = { freeLimit: number; monthlyPriceCents: number; chargeExtras: boolean };
type Category = { id: string; name: string; slug: string; parent_id: string | null; is_restricted: boolean; is_active: boolean };
type ReviewItem = {
  vendor_id: string;
  category_id: string;
  status: string;
  is_main: boolean;
  notice_until: string | null;
  vendors: { business_name: string } | null;
  category: Category | null;
  document: { status: string; reason: string | null; url: string | null } | null;
};
type State = { settings: Settings; categories: Category[]; reviewQueue: ReviewItem[] };

export function AdminVendorCategorySettings() {
  const [state, setState] = useState<State | null>(null);
  const [settings, setSettings] = useState<Settings>({ freeLimit: 3, monthlyPriceCents: 4900, chargeExtras: false });
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState("");

  async function load() {
    const response = await fetch("/api/admin/vendor-categories", { cache: "no-store" });
    const body = await response.json() as State & { error?: string };
    if (!response.ok) throw new Error(body.error ?? "Could not load vendor category settings.");
    setState(body);
    setSettings(body.settings);
  }

  useEffect(() => {
    void load().catch((reason) => setError(reason instanceof Error ? reason.message : "Could not load vendor category settings."));
  }, []);

  async function submit(payload: Record<string, unknown>, key: string) {
    setBusy(key);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/vendor-categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not save vendor category settings.");
      setMessage("Vendor category setting saved.");
      setReasons((current) => ({ ...current, [key]: "" }));
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save vendor category settings.");
    } finally {
      setBusy("");
    }
  }

  if (!state) return <section className="card p-5">Loading vendor category settings…</section>;

  return <div className="grid gap-6">
    {error && <p role="alert" className="rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]">{error}</p>}
    {message && <p role="status" className="rounded-xl bg-[var(--success-bg)] p-3 text-sm text-[var(--success)]">{message}</p>}
    <section className="card grid gap-4 p-5">
      <div>
        <h2 className="text-xl font-black">Extra category billing</h2>
        <p className="mt-1 text-sm text-[var(--text-2)]">The free limit includes the main category. Extra-category payments use the business Paystack account and recur monthly by card.</p>
      </div>
      <label className="flex items-center justify-between gap-3 rounded-lg border border-[var(--line)] p-3">
        <span><strong>Charge for extra categories</strong><small className="block text-[var(--text-2)]">When off, vendors can add unlimited categories for free.</small></span>
        <input type="checkbox" checked={settings.chargeExtras} onChange={(event) => setSettings((current) => ({ ...current, chargeExtras: event.target.checked }))} />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-sm font-bold">Free categories (including main)
          <input className="rounded-lg border p-2" type="number" min={1} max={100} value={settings.freeLimit}
            onChange={(event) => setSettings((current) => ({ ...current, freeLimit: Number(event.target.value) }))} />
        </label>
        <label className="grid gap-1 text-sm font-bold">Monthly price per extra category (cents)
          <input className="rounded-lg border p-2" type="number" min={1} max={10000000} value={settings.monthlyPriceCents}
            onChange={(event) => setSettings((current) => ({ ...current, monthlyPriceCents: Number(event.target.value) }))} />
        </label>
      </div>
      <p className="text-sm text-[var(--text-2)]">Current fee: {zar(settings.monthlyPriceCents)} per category per month.</p>
      <button type="button" className="btn btn-primary justify-self-start" disabled={Boolean(busy)}
        onClick={() => void submit({ action: "save_settings", ...settings }, "settings")}>
        {busy === "settings" ? "Saving…" : "Save billing settings"}
      </button>
    </section>

    <section className="card grid gap-4 p-5">
      <div>
        <h2 className="text-xl font-black">Restricted categories</h2>
        <p className="mt-1 text-sm text-[var(--text-2)]">Liquor, Hubbly/Shisha and tobacco require document review. Approval never waives monthly category fees.</p>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {state.categories.map((category) => <label key={category.id} className="flex items-center justify-between gap-3 rounded-lg border border-[var(--line)] p-3">
          <span><strong>{category.name}</strong>{category.parent_id && <small className="block text-[var(--text-2)]">Subcategory</small>}</span>
          <input type="checkbox" checked={category.is_restricted}
            onChange={(event) => void submit({
              action: "set_restricted",
              categoryId: category.id,
              restricted: event.target.checked,
            }, `restriction:${category.id}`)} />
        </label>)}
      </div>
    </section>

    <section className="card grid gap-4 p-5">
      <div>
        <h2 className="text-xl font-black">Restricted category review</h2>
        <p className="mt-1 text-sm text-[var(--text-2)]">Approve documents before listing restricted products. Reject or revoke with a reason.</p>
      </div>
      {state.reviewQueue.map((item) => {
        const key = `${item.vendor_id}:${item.category_id}`;
        return <article key={key} className="grid gap-3 rounded-xl border border-[var(--line)] p-4">
          <div>
            <h3 className="font-bold">{item.vendors?.business_name ?? "Vendor"} · {item.category?.name ?? "Category"}{item.is_main ? " (main)" : ""}</h3>
            <p className="text-sm text-[var(--text-2)]">Status: {item.status.replaceAll("_", " ")} · document: {item.document?.status?.replaceAll("_", " ") ?? "not uploaded"}</p>
          </div>
          {item.document?.url && <a className="font-bold text-[var(--brand)] underline" href={item.document.url} target="_blank" rel="noreferrer">View private supporting document</a>}
          {item.document?.reason && <p className="text-sm text-[var(--danger)]">Previous review: {item.document.reason}</p>}
          <label className="grid gap-1 text-sm font-bold">Review reason
            <input className="rounded-lg border p-2 font-normal" minLength={3} value={reasons[key] ?? ""}
              onChange={(event) => setReasons((current) => ({ ...current, [key]: event.target.value }))} />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-primary" disabled={Boolean(busy) || !item.document}
              onClick={() => void submit({ action: "review", vendorId: item.vendor_id, categoryId: item.category_id, decision: "approve", reason: reasons[key] ?? "" }, key)}>
              Approve
            </button>
            <button type="button" className="btn btn-secondary" disabled={Boolean(busy)}
              onClick={() => void submit({ action: "review", vendorId: item.vendor_id, categoryId: item.category_id, decision: "reject", reason: reasons[key] ?? "" }, key)}>
              Reject
            </button>
            {item.document?.status === "approved" && <button type="button" className="btn btn-secondary" disabled={Boolean(busy)}
              onClick={() => void submit({ action: "review", vendorId: item.vendor_id, categoryId: item.category_id, decision: "revoke", reason: reasons[key] ?? "" }, key)}>
              Revoke approval
            </button>}
          </div>
        </article>;
      })}
      {state.reviewQueue.length === 0 && <p className="rounded-lg bg-[var(--bg)] p-3 text-sm text-[var(--text-2)]">No vendor categories are waiting for review.</p>}
    </section>
  </div>;
}
