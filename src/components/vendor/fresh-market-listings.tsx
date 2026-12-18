"use client";

import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import { zar } from "@/lib/money";

type Category = { id: string; name: string; unit_options: string[] };
type Listing = {
  id: string;
  category_id: string;
  listing_type: "single" | "weight" | "pieces";
  unit: "each" | "per kg" | null;
  weight_value: number | null;
  weight_unit: "g" | "kg" | null;
  pieces: number | null;
  packing: string;
  packing_other_text: string | null;
  price_cents: number;
  stock_qty: number;
  status: string;
  rejection_reason: string | null;
  last_stock_update_at: string;
  amountLabel: string;
  photoUrl: string;
};
type RequestItem = { id: string; requested_name: string; status: string; created_at: string };
type FormState = {
  id?: string;
  categoryId: string;
  listingType: Listing["listing_type"];
  unit: "each" | "per kg";
  weightValue: string;
  weightUnit: "g" | "kg";
  pieces: string;
  packing: string;
  packingOtherText: string;
  price: string;
  stockQty: string;
};
const emptyForm: FormState = {
  categoryId: "",
  listingType: "single",
  unit: "each",
  weightValue: "",
  weightUnit: "g",
  pieces: "",
  packing: "loose",
  packingOtherText: "",
  price: "",
  stockQty: "",
};

export function FreshMarketListings() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [listings, setListings] = useState<Listing[]>([]);
  const [requests, setRequests] = useState<RequestItem[]>([]);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState("");
  const [newCategory, setNewCategory] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refresh = async () => {
    const [listingResponse, requestResponse] = await Promise.all([
      fetch("/api/vendor/fresh-market/listings", { cache: "no-store" }),
      fetch("/api/vendor/fresh-market/requests", { cache: "no-store" }),
    ]);
    const listingBody = await listingResponse.json() as { categories?: Category[]; listings?: Listing[]; error?: string };
    const requestBody = await requestResponse.json() as { requests?: RequestItem[]; error?: string };
    if (!listingResponse.ok) throw new Error(listingBody.error ?? "Could not load your produce listings.");
    if (!requestResponse.ok) throw new Error(requestBody.error ?? "Could not load your category requests.");
    setCategories(listingBody.categories ?? []);
    setListings(listingBody.listings ?? []);
    setRequests(requestBody.requests ?? []);
    setForm((current) => ({ ...current, categoryId: current.categoryId || listingBody.categories?.[0]?.id || "" }));
  };

  useEffect(() => {
    void refresh().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not load listings."))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!photo) {
      setPhotoPreview("");
      return;
    }
    const url = URL.createObjectURL(photo);
    setPhotoPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  const selectedCategory = useMemo(() => categories.find((item) => item.id === form.categoryId), [categories, form.categoryId]);
  const editListing = (listing: Listing) => {
    setForm({
      id: listing.id,
      categoryId: listing.category_id,
      listingType: listing.listing_type,
      unit: listing.unit ?? "each",
      weightValue: listing.weight_value?.toString() ?? "",
      weightUnit: listing.weight_unit ?? "g",
      pieces: listing.pieces?.toString() ?? "",
      packing: listing.packing,
      packingOtherText: listing.packing_other_text ?? "",
      price: (listing.price_cents / 100).toFixed(2),
      stockQty: listing.stock_qty.toString(),
    });
    setPhoto(null);
    setNotice("");
    setError("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const submitListing = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      if (!form.id && !photo) throw new Error("Add a photo of the produce as it is packed.");
      const priceCents = Math.round(Number(form.price) * 100);
      if (!Number.isSafeInteger(priceCents) || priceCents <= 0) throw new Error("Enter a valid price.");
      const data = new FormData();
      if (form.id) data.set("id", form.id);
      data.set("categoryId", form.categoryId);
      data.set("listingType", form.listingType);
      data.set("unit", form.listingType === "single" ? form.unit : "");
      data.set("weightValue", form.listingType === "weight" ? form.weightValue : "");
      data.set("weightUnit", form.listingType === "weight" ? form.weightUnit : "");
      data.set("pieces", form.listingType === "pieces" ? form.pieces : "");
      data.set("packing", form.packing);
      data.set("packingOtherText", form.packing === "other" ? form.packingOtherText : "");
      data.set("priceCents", String(priceCents));
      data.set("stockQty", form.stockQty);
      if (photo) data.set("photo", photo);
      const response = await fetch("/api/vendor/fresh-market/listings", {
        method: form.id ? "PATCH" : "POST",
        body: data,
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not save your listing.");
      setNotice(form.id ? "Listing updated. A changed photo needs admin review before it is shown." : "Listing submitted for admin review.");
      setForm({ ...emptyForm, categoryId: categories[0]?.id ?? "" });
      setPhoto(null);
      await refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save this listing.");
    } finally {
      setSaving(false);
    }
  };

  const submitCategoryRequest = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/vendor/fresh-market/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestedName: newCategory }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not send this category request.");
      setNewCategory("");
      setNotice("Category request sent to admin for review.");
      await refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not send this request.");
    }
  };

  return <main className="vendor-page mx-auto max-w-3xl px-4 py-6">
    <a className="text-sm font-bold text-[var(--primary-700)]" href="/vendor">{"<"} Vendor home</a>
    <p className="vendor-page-kicker">Fresh from local markets</p>
    <h1 className="my-2 text-3xl font-black">Your produce listings</h1>
    <p className="mb-5 text-sm leading-6 text-[var(--text-2)]">List each pack separately. New listings and changed photos are checked by admin before they go live. Confirm today&apos;s stock whenever you update a listing.</p>
    {error && <p className="mb-4 rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]" role="alert">{error}</p>}
    {notice && <p className="mb-4 rounded-xl bg-[var(--success-bg)] p-3 text-sm text-[var(--success)]" role="status">{notice}</p>}
    <form className="card grid gap-4 p-4" onSubmit={(event) => void submitListing(event)}>
      <h2 className="text-lg font-extrabold">{form.id ? "Update listing and confirm stock" : "Add a listing"}</h2>
      <label className="grid gap-1 text-sm font-bold">Produce photo
        <input type="file" accept="image/jpeg,image/png,image/webp" required={!form.id} onChange={(event) => setPhoto(event.currentTarget.files?.[0] ?? null)} />
        <small className="font-normal text-[var(--text-2)]">JPEG, PNG or WebP; up to 5 MB. The image is resized to 800 px and reviewed before publication.</small>
      </label>
      {(photoPreview || (form.id && listings.find((item) => item.id === form.id)?.photoUrl)) && <Image
        src={photoPreview || listings.find((item) => item.id === form.id)!.photoUrl}
        alt="Produce listing preview" width={240} height={180} className="h-40 w-48 rounded-xl object-cover" unoptimized
      />}
      <label className="grid gap-1 text-sm font-bold">Produce category
        <select className="field" value={form.categoryId} required onChange={(event) => setForm((current) => ({ ...current, categoryId: event.target.value }))}>
          <option value="">Choose produce</option>
          {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
        </select>
      </label>
      <fieldset className="grid gap-2">
        <legend className="text-sm font-bold">How is it packed?</legend>
        <select className="field" value={form.packing} onChange={(event) => setForm((current) => ({ ...current, packing: event.target.value }))}>
          <option value="loose">Loose</option><option value="sack">Sack</option>
          <option value="plastic_bucket">Plastic bucket</option><option value="black_plastic_bag">Black plastic bag</option>
          <option value="clear_plastic_bag">Clear plastic bag</option><option value="other">Other</option>
        </select>
        {form.packing === "other" && <input className="field" maxLength={60} required placeholder="Describe the packing" value={form.packingOtherText} onChange={(event) => setForm((current) => ({ ...current, packingOtherText: event.target.value }))} />}
      </fieldset>
      <label className="grid gap-1 text-sm font-bold">Listing type
        <select className="field" value={form.listingType} onChange={(event) => setForm((current) => ({ ...current, listingType: event.target.value as FormState["listingType"] }))}>
          <option value="single">Single</option><option value="weight">By weight</option><option value="pieces">By pieces</option>
        </select>
      </label>
      {form.listingType === "single" && <label className="grid gap-1 text-sm font-bold">Sold by
        <select className="field" value={form.unit} onChange={(event) => setForm((current) => ({ ...current, unit: event.target.value as FormState["unit"] }))}>
          {(selectedCategory?.unit_options ?? ["each", "per kg"]).map((unit) => <option key={unit} value={unit}>{unit}</option>)}
        </select>
      </label>}
      {form.listingType === "weight" && <div className="grid grid-cols-2 gap-3">
        <label className="grid gap-1 text-sm font-bold">Weight
          <input className="field" type="number" step="any" min="0.001" required value={form.weightValue} onChange={(event) => setForm((current) => ({ ...current, weightValue: event.target.value }))} />
        </label>
        <label className="grid gap-1 text-sm font-bold">Unit
          <select className="field" value={form.weightUnit} onChange={(event) => setForm((current) => ({ ...current, weightUnit: event.target.value as "g" | "kg" }))}><option value="g">g</option><option value="kg">kg</option></select>
        </label>
      </div>}
      {form.listingType === "pieces" && <label className="grid gap-1 text-sm font-bold">Pieces in each pack
        <input className="field" type="number" min="1" step="1" required value={form.pieces} onChange={(event) => setForm((current) => ({ ...current, pieces: event.target.value }))} />
      </label>}
      <div className="grid grid-cols-2 gap-3">
        <label className="grid gap-1 text-sm font-bold">Price (R)
          <input className="field" type="number" min="0.01" step="0.01" required value={form.price} onChange={(event) => setForm((current) => ({ ...current, price: event.target.value }))} />
        </label>
        <label className="grid gap-1 text-sm font-bold">Available today
          <input className="field" type="number" min="0" max={form.listingType === "single" && form.unit === "per kg" ? "5000" : "10000"} step={form.listingType === "single" && form.unit === "per kg" ? "0.5" : "1"} required value={form.stockQty} onChange={(event) => setForm((current) => ({ ...current, stockQty: event.target.value }))} />
          {form.listingType === "single" && form.unit === "per kg" && <small className="font-normal text-[var(--text-2)]">Enter kilograms, in 0.5 kg increments.</small>}
        </label>
      </div>
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-primary" type="submit" disabled={saving || !categories.length}>{saving ? "Saving…" : form.id ? "Save and confirm stock" : "Submit for review"}</button>
        {form.id && <button className="btn" type="button" onClick={() => { setForm({ ...emptyForm, categoryId: categories[0]?.id ?? "" }); setPhoto(null); }}>Cancel edit</button>}
      </div>
    </form>

    <form className="card mt-5 flex flex-wrap items-end gap-3 p-4" onSubmit={(event) => void submitCategoryRequest(event)}>
      <label className="grid min-w-52 flex-1 gap-1 text-sm font-bold">Produce not listed? Request a category
        <input className="field" required minLength={2} maxLength={60} value={newCategory} onChange={(event) => setNewCategory(event.target.value)} />
      </label>
      <button className="btn" type="submit">Request category</button>
    </form>
    {requests.length > 0 && <section className="mt-5">
      <h2 className="mb-2 text-lg font-extrabold">Category requests</h2>
      <ul className="card divide-y p-3">{requests.map((item) => <li className="flex justify-between gap-3 py-2 text-sm" key={item.id}><span>{item.requested_name}</span><strong>{item.status}</strong></li>)}</ul>
    </section>}
    <section className="mt-6">
      <h2 className="mb-3 text-lg font-extrabold">Your listings</h2>
      {loading ? <p role="status">Loading listings…</p> : listings.length ? <div className="grid gap-3">
        {listings.map((listing) => <article className="card flex gap-3 p-3" key={listing.id}>
          <Image src={listing.photoUrl} alt="" width={88} height={88} className="h-22 w-22 rounded-xl object-cover" unoptimized />
          <div className="min-w-0 flex-1">
            <strong>{categories.find((category) => category.id === listing.category_id)?.name ?? "Produce"} · {listing.amountLabel}</strong>
            <p className="text-sm text-[var(--text-2)]">{zar(listing.price_cents)} · {listing.stock_qty} available · {listing.status.replace("_", " ")}</p>
            {listing.rejection_reason && <p className="text-sm text-[var(--danger)]">Admin note: {listing.rejection_reason}</p>}
            <p className="text-xs text-[var(--text-2)]">Stock last confirmed {new Date(listing.last_stock_update_at).toLocaleString()}</p>
            <button type="button" className="cm-link-button mt-1" onClick={() => editListing(listing)}>Edit / confirm today&apos;s stock</button>
          </div>
        </article>)}
      </div> : <p className="card p-4 text-sm text-[var(--text-2)]">No produce listings yet.</p>}
    </section>
  </main>;
}
