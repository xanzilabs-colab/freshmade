"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ORDER_REVIEW_TAGS, type OrderReviewTag } from "@/lib/order-review-tags";
import { supabaseBrowser } from "@/lib/supabase/browser";

type OrderReviewData = {
  order: {
    id: string;
    number: number;
    vendor: { business_name: string; slug: string } | null;
    items: { product_id: string; name_snapshot: string; quantity: number; image_url?: string | null }[];
  };
  review: {
    rating: number;
    body: string;
    tags: OrderReviewTag[];
    photoPaths: string[];
    photos: string[];
  } | null;
  productReviews: { product_id: string; rating: number; body: string }[];
};

const RATING_WORDS = ["", "Poor", "Fair", "Good", "Great", "Excellent"];

function RatingInput({ label, value, onChange }: { label: string; value: number; onChange: (rating: number) => void }) {
  return <div className="cm-rstars" role="group" aria-label={label}>
    <div>{[1, 2, 3, 4, 5].map((rating) => <button
      key={rating}
      type="button"
      aria-label={`${rating} ${rating === 1 ? "star" : "stars"}`}
      aria-pressed={value === rating}
      className={rating <= value ? "is-selected" : ""}
      onClick={() => onChange(rating)}
    >★</button>)}</div>
    <span aria-live="polite">{RATING_WORDS[value] || "Tap a star"}</span>
  </div>;
}

export function ReviewOrderForm({ orderId }: { orderId: string }) {
  const router = useRouter();
  const [data, setData] = useState<OrderReviewData | null>(null);
  const [rating, setRating] = useState(0);
  const [body, setBody] = useState("");
  const [tags, setTags] = useState<OrderReviewTag[]>([]);
  const [photos, setPhotos] = useState<{ path: string; url: string }[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  const [filePreviews, setFilePreviews] = useState<string[]>([]);
  const [itemReviews, setItemReviews] = useState<Record<string, { rating: number; body: string }>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [dirty, setDirty] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [showPrivacy, setShowPrivacy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const urls = files.map((file) => URL.createObjectURL(file));
    setFilePreviews(urls);
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, [files]);

  useEffect(() => {
    let active = true;
    void fetch(`/api/orders/${orderId}/review`, { cache: "no-store" }).then(async (response) => {
      const result = await response.json() as OrderReviewData & { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not load this order review.");
      if (!active) return;
      setData(result);
      const requestedRating = Number(new URLSearchParams(window.location.search).get("rating"));
      setRating(result.review?.rating ?? (requestedRating >= 1 && requestedRating <= 5 ? requestedRating : 0));
      setBody(result.review?.body ?? "");
      setTags(result.review?.tags ?? []);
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

  function leave() {
    if (dirty) setConfirmDiscard(true);
    else router.push(`/orders/${orderId}`);
  }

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
    setDirty(true);
    setFiles((current) => [...current, ...incoming]);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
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
        body: JSON.stringify({ rating, body, tags, photoPaths, productReviews: productReviewPayload }),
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
        review: { rating, body, tags, photoPaths, photos: savedPhotos.map((photo) => photo.url) },
      } : current);
      setDirty(false);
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

  return <main className="cm-rpage">
    <header className="cm-rhead">
      <button className="cm-rback" type="button" onClick={leave} aria-label="Back to order">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7" /></svg>
      </button>
      <strong>Rate order</strong>
      <span aria-hidden="true" />
    </header>

    {loading
      ? <div className="cm-rloading" role="status">Loading your order…</div>
      : error && !data
        ? <section className="cm-rload-error" role="alert"><h1>Could not load this order</h1><p>{error}</p><button type="button" onClick={() => router.push(`/orders/${orderId}`)}>Back to order</button></section>
        : data && <>
          <section className="cm-rhero">
            {data.order.items[0]?.image_url && <Image src={data.order.items[0].image_url} alt="" width={500} height={300} unoptimized />}
            <p>Order #{data.order.number}</p>
            <h1 id="review-title">How was your order?</h1>
            <span>{data.order.vendor?.business_name ?? "Local shop"} · {data.order.items.reduce((total, item) => total + item.quantity, 0)} items</span>
          </section>

          <form className="cm-rform" onSubmit={(event) => void save(event)}>
            <section className="cm-rsection" id="shop-card">
              <div className="cm-rsection-heading">
                <h2>Rate the shop <span>Required</span></h2>
                <strong>{RATING_WORDS[rating]}</strong>
              </div>
              <RatingInput
                label="Rate the shop from 1 to 5 stars"
                value={rating}
                onChange={(value) => { setRating(value); setDirty(true); }}
              />
              {error && data && <p className="cm-rerror" role="alert">{error}</p>}
              <h3>What stood out?</h3>
              <div className="cm-rtags">
                {ORDER_REVIEW_TAGS.map((tag) => <button
                  key={tag}
                  type="button"
                  aria-pressed={tags.includes(tag)}
                  onClick={() => {
                    setTags((current) => current.includes(tag) ? current.filter((value) => value !== tag) : [...current, tag]);
                    setDirty(true);
                  }}
                >{tag}</button>)}
              </div>
              <label className="cm-rfield">
                <span><b>Add a comment</b><em>Optional</em></span>
                <small>{body.length}/500</small>
                <textarea maxLength={500} rows={3} value={body} onChange={(event) => { setBody(event.target.value); setDirty(true); }} placeholder="What did you enjoy? What could be better?" />
              </label>
            </section>

            <section className="cm-rsection">
              <div className="cm-rsection-heading">
                <h2>Add photos <span>Optional · up to 3</span></h2>
                <small>{photos.length + files.length ? `${photos.length + files.length} of 3` : ""}</small>
              </div>
              <input
                ref={fileInput}
                className="cm-rfile-input"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                disabled={photos.length + files.length >= 3}
                onChange={(event) => {
                  addFiles(event.currentTarget.files);
                  event.currentTarget.value = "";
                }}
              />
              <div className="cm-rphotos">
                {photos.map((photo) => <div className="cm-rphoto" key={photo.path}>
                  {photo.url && <Image src={photo.url} alt="Attached review photo" width={88} height={88} unoptimized />}
                  <button type="button" onClick={() => { setPhotos((current) => current.filter((item) => item.path !== photo.path)); setDirty(true); }} aria-label="Remove attached photo">×</button>
                </div>)}
                {filePreviews.map((url, index) => <div className="cm-rphoto" key={`${files[index]?.name}-${index}`}>
                  <Image src={url} alt={files[index]?.name ?? "Selected review photo"} width={88} height={88} unoptimized />
                  <button type="button" onClick={() => { setFiles((current) => current.filter((_, fileIndex) => fileIndex !== index)); setDirty(true); }} aria-label={`Remove ${files[index]?.name ?? "selected photo"}`}>×</button>
                </div>)}
                {photos.length + files.length < 3 && <button className="cm-rphoto-add" type="button" onClick={() => fileInput.current?.click()}>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.2" /></svg>
                  Add
                </button>}
              </div>
              <p className="cm-rhint">JPG, PNG or WebP, up to 5 MB each.</p>
            </section>

            <section className="cm-rsection">
              <div className="cm-rsection-heading">
                <h2>Rate your items <span>Optional</span></h2>
              </div>
              <p className="cm-rhint">Your item ratings and notes appear on the menu item pages.</p>
              {data.order.items.map((item) => {
                const review = itemReviews[item.product_id] ?? { rating: 0, body: "" };
                return <div className="cm-ritem" key={item.product_id}>
                  <div className="cm-ritem-heading">
                    <span className="cm-ritem-thumb">
                      {item.image_url ? <Image src={item.image_url} alt="" width={56} height={56} unoptimized /> : <span aria-hidden>🍽</span>}
                    </span>
                    <span><b>{item.name_snapshot}</b><small>Qty {item.quantity}</small></span>
                    <strong>{RATING_WORDS[review.rating]}</strong>
                  </div>
                  <RatingInput
                    label={`Rate ${item.name_snapshot} from 1 to 5 stars`}
                    value={review.rating}
                    onChange={(value) => {
                      setItemReviews((current) => ({ ...current, [item.product_id]: { ...review, rating: value } }));
                      setDirty(true);
                    }}
                  />
                  <label className="cm-rfield">
                    <span><b>Add a note</b><em>Optional</em></span>
                    <small>{review.body.length}/250</small>
                    <textarea maxLength={250} rows={2} value={review.body} onChange={(event) => {
                      setItemReviews((current) => ({ ...current, [item.product_id]: { ...review, body: event.target.value } }));
                      setDirty(true);
                    }} placeholder="Freshness, spice level, portion size…" />
                  </label>
                </div>;
              })}
              <p className="cm-rhint">Your first name is shown with public reviews. <button type="button" onClick={() => setShowPrivacy(true)}>Privacy</button></p>
            </section>

            {error && <p className="cm-rerror" role="alert">{error}</p>}
            {message && <p className="cm-rmessage" role="status">{message}</p>}
            <div className="cm-rfoot">
              <button className="cm-rsubmit" type="submit" disabled={saving || rating < 1}>
                {saving ? "Saving review…" : data.review ? "Update review" : "Submit review"}
              </button>
            </div>
          </form>
        </>}

    {confirmDiscard && <div className="cm-rmodal-backdrop" role="presentation">
      <section className="cm-rmodal" role="dialog" aria-modal="true" aria-labelledby="discard-title">
        <h2 id="discard-title">Discard your review?</h2>
        <p>Your ratings, notes and photos won’t be saved.</p>
        <button className="cm-rsubmit" type="button" onClick={() => setConfirmDiscard(false)}>Keep editing</button>
        <button className="cm-rghost" type="button" onClick={() => router.push(`/orders/${orderId}`)}>Discard</button>
      </section>
    </div>}
    {showPrivacy && <div className="cm-rmodal-backdrop" role="presentation">
      <section className="cm-rmodal" role="dialog" aria-modal="true" aria-labelledby="privacy-title">
        <h2 id="privacy-title">Reviews and privacy</h2>
        <p>Your shop rating, comment and photos are shown publicly under your first name. Item ratings and notes appear on each item’s menu page.</p>
        <button className="cm-rsubmit" type="button" onClick={() => setShowPrivacy(false)}>Got it</button>
      </section>
    </div>}
  </main>;
}
