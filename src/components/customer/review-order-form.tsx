"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";

type OrderReviewData = {
  order: {
    id: string;
    number: number;
    vendor: { business_name: string; slug: string } | null;
    items: { product_id: string; name_snapshot: string; quantity: number }[];
  };
  review: {
    rating: number;
    body: string;
    photoPaths: string[];
    photos: string[];
  } | null;
  productReviews: { product_id: string; rating: number; body: string }[];
};

function RatingInput({ label, value, onChange }: { label: string; value: number; onChange: (rating: number) => void }) {
  return <div className="cm-review-rating" role="group" aria-label={label}>
    {[1, 2, 3, 4, 5].map((rating) => <button
      key={rating}
      type="button"
      aria-label={`${rating} ${rating === 1 ? "star" : "stars"}`}
      aria-pressed={value === rating}
      className={rating <= value ? "is-selected" : ""}
      onClick={() => onChange(rating)}
    >★</button>)}
  </div>;
}

export function ReviewOrderForm({ orderId }: { orderId: string }) {
  const [data, setData] = useState<OrderReviewData | null>(null);
  const [rating, setRating] = useState(0);
  const [body, setBody] = useState("");
  const [photos, setPhotos] = useState<{ path: string; url: string }[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  const [itemReviews, setItemReviews] = useState<Record<string, { rating: number; body: string }>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    void fetch(`/api/orders/${orderId}/review`, { cache: "no-store" }).then(async (response) => {
      const result = await response.json() as OrderReviewData & { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not load this order review.");
      if (!active) return;
      setData(result);
      setRating(result.review?.rating ?? 0);
      setBody(result.review?.body ?? "");
      setPhotos((result.review?.photoPaths ?? []).map((path, index) => ({ path, url: result.review?.photos[index] ?? "" })));
      const existing = new Map(result.productReviews.map((review) => [review.product_id, review]));
      setItemReviews(Object.fromEntries(result.order.items.map((item) => {
        const review = existing.get(item.product_id);
        return [item.product_id, { rating: review?.rating ?? 0, body: review?.body ?? "" }];
      })));
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : "Could not load this order review.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [orderId]);

  function addFiles(selected: FileList | null) {
    if (!selected) return;
    const incoming = Array.from(selected);
    if (incoming.some((file) => !["image/jpeg", "image/png", "image/webp"].includes(file.type))) {
      setError("Choose JPEG, PNG, or WebP images.");
      return;
    }
    if (incoming.some((file) => file.size > 5 * 1024 * 1024)) {
      setError("Each image must be 5 MB or smaller.");
      return;
    }
    if (photos.length + files.length + incoming.length > 3) {
      setError("You can attach up to 3 images.");
      return;
    }
    setError("");
    setFiles((current) => [...current, ...incoming]);
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data || rating < 1 || rating > 5) {
      setError("Choose a star rating for the shop before saving.");
      return;
    }
    setSaving(true);
    setError("");
    setMessage("");
    const uploadedPaths: string[] = [];
    try {
      const { data: authData, error: authError } = await supabaseBrowser().auth.getUser();
      if (authError) throw authError;
      if (!authData.user) throw new Error("Sign in to save your review.");
      for (const file of files) {
        const extension = file.type === "image/jpeg" ? "jpg" : file.type === "image/png" ? "png" : "webp";
        const path = `${authData.user.id}/${orderId}/${crypto.randomUUID()}.${extension}`;
        const { error: uploadError } = await supabaseBrowser().storage.from("review-images").upload(path, file, {
          contentType: file.type,
          cacheControl: "31536000",
          upsert: false,
        });
        if (uploadError) throw uploadError;
        uploadedPaths.push(path);
      }

      const photoPaths = [...photos.map((photo) => photo.path), ...uploadedPaths];
      const productReviewPayload = data.order.items.map((item) => ({
        productId: item.product_id,
        rating: itemReviews[item.product_id]?.rating || null,
        body: itemReviews[item.product_id]?.body ?? "",
      }));
      const response = await fetch(`/api/orders/${orderId}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rating, body, photoPaths, productReviews: productReviewPayload }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not save your review.");

      const savedPhotos = photoPaths.map((path) => ({
        path,
        url: supabaseBrowser().storage.from("review-images").getPublicUrl(path).data.publicUrl,
      }));
      setPhotos(savedPhotos);
      setFiles([]);
      setData((current) => current ? {
        ...current,
        review: { rating, body, photoPaths, photos: savedPhotos.map((photo) => photo.url) },
      } : current);
      setMessage("Your review has been saved. Thank you!");
    } catch (reason) {
      if (uploadedPaths.length) {
        const { error: cleanupError } = await supabaseBrowser().storage.from("review-images").remove(uploadedPaths);
        if (cleanupError) console.error("Could not remove review photos after a failed save.", cleanupError);
      }
      setError(reason instanceof Error ? reason.message : "Could not save your review.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <section className="cm-review-card"><p>Loading your order…</p></section>;
  if (error && !data) return <section className="cm-review-card" role="alert"><h1>Could not load this order</h1><p>{error}</p></section>;
  if (!data) return null;

  return <section className="cm-review-card">
    <p className="cm-eyebrow">Order #{data.order.number}</p>
    <h1>{data.review ? "Update your review" : "Rate your order"}</h1>
    <p className="cm-review-intro">{data.order.vendor?.business_name ?? "Local shop"} · Share how the order went.</p>
    <form onSubmit={(event) => void save(event)}>
      <fieldset className="cm-review-section">
        <legend>Rate the shop <span>Required</span></legend>
        <RatingInput label="Rate the shop from 1 to 5 stars" value={rating} onChange={setRating} />
        <label className="cm-review-field">Your review <span>Optional</span>
          <textarea maxLength={2000} rows={4} value={body} onChange={(event) => setBody(event.target.value)} placeholder="What did you enjoy? What could be better?" />
        </label>
      </fieldset>

      <fieldset className="cm-review-section">
        <legend>Photos <span>Optional · up to 3</span></legend>
        <input type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={photos.length + files.length >= 3} onChange={(event) => {
          addFiles(event.currentTarget.files);
          event.currentTarget.value = "";
        }} />
        {(photos.length > 0 || files.length > 0) && <ul className="cm-review-files">
          {photos.map((photo) => <li key={photo.path}>
            {photo.url && <Image src={photo.url} alt="Attached review photo" width={72} height={72} unoptimized />}
            <span>Attached photo</span>
            <button type="button" onClick={() => setPhotos((current) => current.filter((item) => item.path !== photo.path))} aria-label="Remove attached photo">Remove</button>
          </li>)}
          {files.map((file, index) => <li key={`${file.name}-${index}`}><span>{file.name}</span>
            <button type="button" onClick={() => setFiles((current) => current.filter((_, fileIndex) => fileIndex !== index))} aria-label={`Remove ${file.name}`}>Remove</button>
          </li>)}
        </ul>}
      </fieldset>

      <fieldset className="cm-review-section">
        <legend>Rate menu items <span>Optional</span></legend>
        <p className="cm-review-help">Your item ratings will appear on the menu item pages.</p>
        {data.order.items.map((item) => {
          const review = itemReviews[item.product_id] ?? { rating: 0, body: "" };
          return <div className="cm-review-product" key={item.product_id}>
            <strong>{item.name_snapshot}{item.quantity > 1 ? ` · ${item.quantity} ordered` : ""}</strong>
            <RatingInput
              label={`Rate ${item.name_snapshot} from 1 to 5 stars`}
              value={review.rating}
              onChange={(value) => setItemReviews((current) => ({ ...current, [item.product_id]: { ...review, rating: value } }))}
            />
            <label className="cm-review-field">Item review <span>Optional</span>
              <textarea maxLength={2000} rows={2} value={review.body} onChange={(event) => setItemReviews((current) => ({ ...current, [item.product_id]: { ...review, body: event.target.value } }))} placeholder="Add a note about this item" />
            </label>
          </div>;
        })}
      </fieldset>
      {error && <p className="fm-snackbar fm-snackbar--error" role="alert">{error}</p>}
      {message && <p className="fm-snackbar fm-snackbar--success" role="status">{message}</p>}
      <button className="cm-button cm-review-submit" type="submit" disabled={saving || rating < 1}>
        {saving ? "Saving review…" : data.review ? "Update review" : "Submit review"}
      </button>
    </form>
  </section>;
}
