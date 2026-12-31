"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { zar } from "@/lib/money";

type Category = { id: string; slug: string; name: string; parent_id: string | null; is_active: boolean; is_restricted: boolean; selected: boolean };
type Membership = {
  category_id: string;
  status: string;
  is_main: boolean;
  notice_until: string | null;
  paid_through: string | null;
  subcategoryIds: string[];
  documentStatus: string | null;
  documentReason: string | null;
  hasDocument: boolean;
  category: Category | null;
};
type State = {
  categories: Category[];
  memberships: Membership[];
  settings: { freeLimit: number; monthlyPriceCents: number; chargeExtras: boolean };
};

const endpoint = "/api/vendor/categories";

export function VendorCategoryManager() {
  const [state, setState] = useState<State | null>(null);
  const [categoryId, setCategoryId] = useState("");
  const [subcategoryIds, setSubcategoryIds] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    const response = await fetch(endpoint, { cache: "no-store" });
    const body = await response.json() as State & { error?: string };
    if (!response.ok) throw new Error(body.error ?? "Could not load vendor categories.");
    setState(body);
    return body;
  }, []);

  useEffect(() => {
    void load().catch((reason) => setError(reason instanceof Error ? reason.message : "Could not load vendor categories."));
  }, [load]);

  useEffect(() => {
    const reference = new URLSearchParams(window.location.search).get("category_payment");
    if (!reference) return;
    let active = true;
    void (async () => {
      try {
        setBusy("verify");
        const response = await fetch(`${endpoint}/verify`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reference }),
        });
        const body = await response.json() as { status?: string; error?: string };
        if (!response.ok && response.status !== 202) throw new Error(body.error ?? "Could not verify the category payment.");
        if (!active) return;
        setMessage(body.status === "active"
          ? "Payment verified. The category is now unlocked."
          : "Payment is processing. Refresh in a moment to see the result.");
        await load();
        const url = new URL(window.location.href);
        url.searchParams.delete("category_payment");
        window.history.replaceState({}, "", url);
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : "Could not verify the category payment.");
      } finally {
        if (active) setBusy("");
      }
    })();
    return () => { active = false; };
  }, [load]);

  const roots = useMemo(() => state?.categories.filter((category) => !category.parent_id) ?? [], [state]);
  const addableRoots = roots.filter((category) => !state?.memberships.some((membership) =>
    membership.category_id === category.id && membership.status !== "removed"));
  const selectedRoot = roots.find((category) => category.id === categoryId);
  const newSubcategories = state?.categories.filter((category) => category.parent_id === categoryId && category.is_active) ?? [];
  const needsFee = Boolean(state?.settings.chargeExtras && state.memberships.length >= state.settings.freeLimit);

  async function addCategory(event: React.FormEvent) {
    event.preventDefault();
    if (!categoryId) return;
    setError("");
    setMessage("");
    setBusy("add");
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ categoryId, subcategoryIds }),
      });
      const body = await response.json() as { redirectUrl?: string; status?: string; error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not add this category.");
      if (body.redirectUrl) {
        window.location.assign(body.redirectUrl);
        return;
      }
      setMessage(body.status === "pending_review"
        ? "Category added. Upload the required document; an admin must approve it before products can be listed."
        : "Category added to your profile.");
      setCategoryId("");
      setSubcategoryIds([]);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not add this category.");
    } finally {
      setBusy("");
    }
  }

  async function saveSubcategories(membership: Membership, ids: string[]) {
    setError("");
    setMessage("");
    setBusy(`save:${membership.category_id}`);
    try {
      const response = await fetch(endpoint, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ categoryId: membership.category_id, subcategoryIds: ids }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not save subcategories.");
      setMessage("Subcategories saved.");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save subcategories.");
    } finally {
      setBusy("");
    }
  }

  async function removeCategory(membership: Membership) {
    if (!window.confirm(`Remove ${membership.category?.name ?? "this category"}? Its products will be hidden, not deleted.`)) return;
    setError("");
    setMessage("");
    setBusy(`remove:${membership.category_id}`);
    try {
      const response = await fetch(endpoint, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ categoryId: membership.category_id }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not remove the category.");
      setMessage("Category removed. Its products are hidden and can be restored by adding the category again.");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not remove the category.");
    } finally {
      setBusy("");
    }
  }

  async function payForCategory(categoryIdToPay: string) {
    setError("");
    setMessage("");
    setBusy(`pay:${categoryIdToPay}`);
    try {
      const response = await fetch(`${endpoint}/billing`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ categoryId: categoryIdToPay }),
      });
      const body = await response.json() as { redirectUrl?: string; error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not start Paystack checkout.");
      if (!body.redirectUrl) throw new Error("Paystack did not return a checkout link.");
      window.location.assign(body.redirectUrl);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not start Paystack checkout.");
      setBusy("");
    }
  }

  async function uploadDocument(categoryIdToUpload: string, file?: File) {
    if (!file) return;
    setError("");
    setMessage("");
    setBusy(`upload:${categoryIdToUpload}`);
    try {
      const preparedResponse = await fetch(`${endpoint}/document`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "prepare", categoryId: categoryIdToUpload, mime: file.type, size: file.size }),
      });
      const prepared = await preparedResponse.json() as { path?: string; token?: string; error?: string };
      if (!preparedResponse.ok || !prepared.path || !prepared.token) {
        throw new Error(prepared.error ?? "Could not prepare the document upload.");
      }
      const { error: uploadError } = await supabaseBrowser().storage.from("vendor-private")
        .uploadToSignedUrl(prepared.path, prepared.token, file, { contentType: file.type, upsert: false });
      if (uploadError) throw new Error(`Document upload failed: ${uploadError.message}`);
      const completeResponse = await fetch(`${endpoint}/document`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "complete", categoryId: categoryIdToUpload, path: prepared.path }),
      });
      const completed = await completeResponse.json() as { error?: string };
      if (!completeResponse.ok) throw new Error(completed.error ?? "Could not attach the uploaded document.");
      setMessage("Document uploaded. Admin review is required before this category can be used.");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not upload the supporting document.");
    } finally {
      setBusy("");
    }
  }

  if (!state) return <section className="card mt-5 p-5"><p>Loading categories…</p></section>;

  return <section className="card mt-5 space-y-4 p-5">
    <div>
      <h2 className="text-xl font-black">Shop categories</h2>
      <p className="mt-1 text-sm text-[var(--text-2)]">
        Your main category cannot be removed. Add categories and choose the subcategories you sell.
        {state.settings.chargeExtras
          ? ` The first ${state.settings.freeLimit} categories are free; each additional category is ${zar(state.settings.monthlyPriceCents)} per month by Paystack.`
          : " Extra categories are currently free."}
      </p>
    </div>
    {error && <p role="alert" className="rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]">{error}</p>}
    {message && <p role="status" className="rounded-xl bg-[var(--success-bg)] p-3 text-sm text-[var(--success)]">{message}</p>}
    {state.memberships.map((membership) => {
      const children = state.categories.filter((category) => category.parent_id === membership.category_id && category.is_active);
      const selected = new Set(membership.subcategoryIds);
      return <article key={membership.category_id} className="grid gap-3 rounded-xl border border-[var(--line)] p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="font-bold">{membership.category?.name ?? "Category"} {membership.is_main && <span className="text-xs text-[var(--muted)]">(main)</span>}</h3>
            <p className="text-sm text-[var(--text-2)]">Status: {membership.status.replaceAll("_", " ")}{membership.paid_through ? ` · paid through ${new Date(membership.paid_through).toLocaleDateString()}` : ""}{membership.notice_until ? ` · notice until ${new Date(membership.notice_until).toLocaleDateString()}` : ""}</p>
            {membership.documentReason && <p className="mt-1 text-sm text-[var(--danger)]">Admin note: {membership.documentReason}</p>}
          </div>
          {!membership.is_main && <button type="button" className="btn btn-secondary" disabled={Boolean(busy)} onClick={() => void removeCategory(membership)}>Remove</button>}
        </div>
        {children.length > 0 && <fieldset className="grid gap-2">
          <legend className="text-sm font-bold">Subcategories</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {children.map((child) => <label key={child.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={selected.has(child.id)} disabled={membership.status === "pending_review" || membership.status === "rejected"} onChange={(event) => {
                const next = new Set(selected);
                if (event.target.checked) next.add(child.id); else next.delete(child.id);
                void saveSubcategories(membership, [...next]);
              }} />
              {child.name}
            </label>)}
          </div>
        </fieldset>}
        {membership.category?.is_restricted && membership.documentStatus !== "approved"
          && <div className="rounded-lg bg-[var(--warning-bg)] p-3 text-sm">
            <p>Restricted category: upload supporting documents for admin approval. Products remain unavailable until approval.</p>
            <label className="mt-2 block font-semibold">Supporting document (PDF, JPEG, PNG or WebP)
              <input className="field mt-1" type="file" accept="application/pdf,image/jpeg,image/png,image/webp"
                disabled={Boolean(busy)} onChange={(event) => {
                  void uploadDocument(membership.category_id, event.target.files?.[0]);
                  event.currentTarget.value = "";
                }} />
            </label>
            {membership.hasDocument && <p className="mt-1">Document status: {membership.documentStatus?.replaceAll("_", " ")}</p>}
          </div>}
        {membership.status === "pending_payment" && <button type="button" className="btn btn-primary justify-self-start"
          disabled={Boolean(busy)} onClick={() => void payForCategory(membership.category_id)}>
          {busy === `pay:${membership.category_id}` ? "Opening Paystack…" : `Pay ${zar(state.settings.monthlyPriceCents)} monthly with Paystack`}
        </button>}
      </article>;
    })}
    {addableRoots.length > 0 && <form className="grid gap-3 rounded-xl border border-[var(--line)] p-4" onSubmit={(event) => void addCategory(event)}>
      <h3 className="font-bold">Add a category</h3>
      <label className="grid gap-1 text-sm font-semibold">Category
        <select className="field" required value={categoryId} onChange={(event) => { setCategoryId(event.target.value); setSubcategoryIds([]); }}>
          <option value="">Choose category</option>
          {addableRoots.map((category) => <option key={category.id} value={category.id}>{category.name}{category.is_restricted ? " · admin approval required" : ""}</option>)}
        </select>
      </label>
      {newSubcategories.length > 0 && <fieldset className="grid gap-2">
        <legend className="text-sm font-bold">Subcategories you sell</legend>
        {newSubcategories.map((category) => <label key={category.id} className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={subcategoryIds.includes(category.id)} onChange={(event) => setSubcategoryIds((current) =>
            event.target.checked ? [...current, category.id] : current.filter((id) => id !== category.id))} />
          {category.name}
        </label>)}
      </fieldset>}
      {selectedRoot?.is_restricted && <p className="text-sm text-[var(--text-2)]">A supporting document and admin approval are required before listing restricted products.</p>}
      {!selectedRoot?.is_restricted && needsFee && state.settings.chargeExtras && <p className="text-sm text-[var(--text-2)]">This category is {zar(state.settings.monthlyPriceCents)} per month. You will be sent to Paystack to pay by card.</p>}
      <button type="submit" className="btn btn-primary justify-self-start" disabled={Boolean(busy) || !categoryId}>
        {busy === "add" ? "Adding…" : needsFee && state.settings.chargeExtras && !selectedRoot?.is_restricted ? "Continue to Paystack" : "Add category"}
      </button>
    </form>}
  </section>;
}
