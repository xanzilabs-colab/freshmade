"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { zar } from "@/lib/money";

type Listing = {
  id: string;
  seller_vendor_id: string;
  category_id: string;
  listing_type: string;
  unit: string | null;
  weight_value: number | null;
  weight_unit: string | null;
  pieces: number | null;
  packing: string;
  packing_other_text: string | null;
  price_cents: number;
  stock_qty: number;
  status: string;
  rejection_reason: string | null;
  rejected_photo_path: string | null;
  photo_path: string;
  photoUrl: string;
  last_stock_update_at: string;
  local_market_categories: { name: string } | null;
  vendors: { business_name: string; slug: string; status: string } | null;
};
type Category = { id: string; name: string; slug: string; unit_options: string[]; is_active: boolean };
type MarketRequest = { id: string; seller_vendor_id: string; requested_name: string; status: string; vendors: { business_name: string } | null };
type Data = { listings: Listing[]; categories: Category[]; requests: MarketRequest[] };

export function FreshMarketModeration() {
  const [data, setData] = useState<Data>({ listings: [], categories: [], requests: [] });
  const [reasonById, setReasonById] = useState<Record<string, string>>({});
  const [categoryName, setCategoryName] = useState("");
  const [categoryUnits, setCategoryUnits] = useState<string[]>(["each", "per kg"]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refresh = async () => {
    const response = await fetch("/api/admin/fresh-market", { cache: "no-store" });
    const body = await response.json() as Data & { error?: string };
    if (!response.ok) throw new Error(body.error ?? "Could not load market moderation.");
    setData(body);
  };
  useEffect(() => {
    void refresh().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not load moderation."))
      .finally(() => setLoading(false));
  }, []);

  const post = async (id: string, payload: Record<string, unknown>, success: string) => {
    setBusy(id);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/admin/fresh-market", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not save this moderation action.");
      setNotice(success);
      await refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not complete this action.");
    } finally {
      setBusy("");
    }
  };

  const createCategory = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!categoryUnits.length) {
      setError("Choose at least one unit option.");
      return;
    }
    await post("category", { action: "create_category", name: categoryName, unitOptions: categoryUnits }, "Produce category added.");
    setCategoryName("");
  };
  const pending = data.listings.filter((listing) => listing.status === "pending_review" || listing.status === "rejected");
  const reason = (id: string) => reasonById[id]?.trim() ?? "";

  return <main className="admin-page">
    <header className="admin-page-header"><div><p className="admin-eyebrow">Fresh from local markets</p><h1>Listing moderation</h1><p>Review produce photos and packs before they appear to customers.</p></div></header>
    {error && <p className="admin-alert admin-alert--error" role="alert">{error}</p>}
    {notice && <p className="admin-alert admin-alert--success" role="status">{notice}</p>}
    {loading ? <p role="status">Loading listings…</p> : <>
      <section className="admin-section">
        <h2>Review queue <span>{pending.length}</span></h2>
        {!pending.length && <p>No listings are waiting for review.</p>}
        <div className="grid gap-4">
          {pending.map((listing) => <article className="admin-card grid gap-4 p-4 md:grid-cols-[200px_1fr]" key={listing.id}>
            <Image src={listing.photoUrl} alt="Produce pack submitted for moderation" width={400} height={300} className="h-48 w-full rounded-xl object-cover" unoptimized />
            <div className="grid content-start gap-2">
              <div><h3>{listing.local_market_categories?.name ?? "Produce"} · {listing.status.replace("_", " ")}</h3>
                <p>{listing.vendors?.business_name ?? "Seller"} · {listing.packing.replaceAll("_", " ")}{listing.packing_other_text ? ` (${listing.packing_other_text})` : ""}</p>
                <p>{listing.listing_type === "weight" ? `${listing.weight_value} ${listing.weight_unit}` : listing.listing_type === "pieces" ? `${listing.pieces} pieces` : listing.unit} · {zar(listing.price_cents)} · {listing.stock_qty} in stock</p>
                <p className="text-sm">Stock last confirmed: {new Date(listing.last_stock_update_at).toLocaleString()}</p>
                {listing.rejection_reason && <p className="text-sm text-red-700">Previous reason: {listing.rejection_reason}</p>}
                {listing.rejected_photo_path === listing.photo_path && <p className="text-sm font-bold text-amber-800">This exact photo was rejected. The seller must upload a new photo before approval.</p>}
              </div>
              <label className="grid gap-1 text-sm font-bold">Reason (required to reject or pause)
                <textarea className="field" rows={2} maxLength={500} value={reasonById[listing.id] ?? ""} onChange={(event) => setReasonById((current) => ({ ...current, [listing.id]: event.target.value }))} />
              </label>
              <div className="flex flex-wrap gap-2">
                <button className="btn btn-primary" disabled={Boolean(busy)} onClick={() => void post(listing.id, { action: "review_listing", listingId: listing.id, decision: "approve" }, "Listing approved.")}>Approve</button>
                <button className="btn" disabled={Boolean(busy) || !reason(listing.id)} onClick={() => void post(listing.id, { action: "review_listing", listingId: listing.id, decision: "reject", reason: reason(listing.id) }, "Listing rejected with reason.")}>Reject</button>
                <button className="btn" disabled={Boolean(busy) || !reason(listing.id)} onClick={() => void post(listing.id, { action: "review_listing", listingId: listing.id, decision: "pause", reason: reason(listing.id) }, "Listing paused.")}>Pause</button>
              </div>
            </div>
          </article>)}
        </div>
      </section>

      <section className="admin-section">
        <h2>All listings</h2>
        <div className="grid gap-2">
          {data.listings.map((listing) => <article className="admin-card flex flex-wrap items-center justify-between gap-3 p-3" key={listing.id}>
            <span><strong>{listing.local_market_categories?.name ?? "Produce"}</strong> · {listing.vendors?.business_name ?? "Seller"} · {listing.status} · {listing.stock_qty} stock</span>
            {listing.status === "paused" && <button className="btn btn-primary" disabled={Boolean(busy)} onClick={() => void post(listing.id, {
              action: "review_listing", listingId: listing.id, decision: "approve",
            }, "Listing approved and resumed.")}>Approve and resume</button>}
            {listing.status !== "paused" && <button className="btn" disabled={Boolean(busy)} onClick={() => {
              const reasonText = window.prompt(`Why pause ${listing.local_market_categories?.name ?? "this listing"}?`);
              if (reasonText?.trim()) void post(listing.id, {
                action: "review_listing", listingId: listing.id, decision: "pause", reason: reasonText.trim(),
              }, "Listing paused.");
            }}>Pause listing</button>}
          </article>)}
        </div>
      </section>

      <section className="admin-section">
        <h2>Produce categories</h2>
        <form className="admin-card mb-4 flex flex-wrap items-end gap-3 p-4" onSubmit={(event) => void createCategory(event)}>
          <label className="grid min-w-48 flex-1 gap-1 text-sm font-bold">New category
            <input className="field" required minLength={2} maxLength={60} value={categoryName} onChange={(event) => setCategoryName(event.target.value)} />
          </label>
          <fieldset className="flex gap-3 text-sm"><legend className="font-bold">Single-sale units</legend>
            {["each", "per kg"].map((unit) => <label key={unit} className="flex items-center gap-1"><input type="checkbox" checked={categoryUnits.includes(unit)} onChange={(event) => setCategoryUnits((current) => event.target.checked ? [...current, unit] : current.filter((value) => value !== unit))} />{unit}</label>)}
          </fieldset>
          <button className="btn btn-primary" disabled={Boolean(busy)} type="submit">Add category</button>
        </form>
        <ul className="grid gap-2">{data.categories.map((category) => <li className="admin-card flex items-center justify-between p-3" key={category.id}>
          <span>{category.name} <small>({category.unit_options.join(", ")})</small></span>
          <button className="btn" disabled={Boolean(busy)} onClick={() => {
            const reasonText = window.prompt(`Why ${category.is_active ? "deactivate" : "reactivate"} ${category.name}?`);
            if (reasonText?.trim()) void post(category.id, { action: "set_category_active", categoryId: category.id, isActive: !category.is_active, reason: reasonText.trim() }, "Category updated.");
          }}>{category.is_active ? "Deactivate" : "Reactivate"}</button>
        </li>)}</ul>
      </section>

      <section className="admin-section">
        <h2>Category requests</h2>
        {!data.requests.filter((item) => item.status === "pending").length && <p>No category requests are waiting.</p>}
        <div className="grid gap-2">{data.requests.filter((item) => item.status === "pending").map((item) => <article className="admin-card flex flex-wrap items-center justify-between gap-3 p-3" key={item.id}>
          <span><strong>{item.requested_name}</strong> · {item.vendors?.business_name ?? "Seller"}</span>
          <div className="flex gap-2">
            <button className="btn btn-primary" disabled={Boolean(busy)} onClick={() => {
              setCategoryName(item.requested_name);
              void post(item.id, { action: "create_category", name: item.requested_name, unitOptions: ["each", "per kg"], requestId: item.id }, "Category created and request approved.");
            }}>Add and approve</button>
            <button className="btn" disabled={Boolean(busy)} onClick={() => {
              const reasonText = window.prompt("Why reject this category request?");
              if (reasonText?.trim()) void post(item.id, { action: "review_request", requestId: item.id, decision: "reject", reason: reasonText.trim() }, "Category request rejected.");
            }}>Reject</button>
          </div>
        </article>)}</div>
      </section>
    </>}
  </main>;
}
