"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type MouseEvent } from "react";
import { useRouter } from "next/navigation";
import { Loader } from "@/components/ui/loader";
import { ORDER_REVIEW_MAX_TAGS, type OrderReviewTag } from "@/lib/order-review-tags";
import { displayProductName } from "@/lib/product-display";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { formatOrderNumber } from "@/lib/order-number";

type OrderReviewData = {
  order: {
    id: string;
    number: number;
    service_number?: string | null;
    vendor: { business_name: string; slug: string; department?: string | null } | null;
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

type ItemReview = { rating: number; body: string };

function orderSourceLabel(vendor: OrderReviewData["order"]["vendor"]) {
  return vendor?.department === "shop" ? "Your order" : vendor?.business_name ?? "Local shop";
}

const RATING_WORDS = ["", "Poor", "Fair", "Good", "Great", "Excellent"];
const REVIEW_TAGS: OrderReviewTag[] = [
  "Fresh and hot",
  "Fast prep",
  "Generous portion",
  "Great packaging",
  "Friendly service",
];
const MAX_PHOTO_SIZE = 5 * 1024 * 1024;
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];

function snapshot(
  rating: number,
  body: string,
  tags: OrderReviewTag[],
  photoPaths: string[],
  itemReviews: Record<string, ItemReview>,
) {
  return JSON.stringify({ rating, body, tags, photoPaths, itemReviews });
}

function StarRating({
  group,
  label,
  rating,
  onChange,
}: {
  group: string;
  label?: string;
  rating: number;
  onChange: (value: number) => void;
}) {
  return <div className="cm-rstars" role="group" aria-label={`Rate ${label ?? (group === "shop" ? "the store" : "this item")} from 1 to 5 stars`}>
    {[1, 2, 3, 4, 5].map((value) => <button
      key={value}
      type="button"
      className={value <= rating ? "is-selected" : ""}
      aria-label={`${value} ${value === 1 ? "star" : "stars"}`}
      aria-pressed={rating === value}
      onClick={() => onChange(value)}
    >★</button>)}
  </div>;
}

export function ReviewOrderForm({
  orderId,
  initialRating,
  onClose,
  onSaved,
}: {
  orderId: string;
  initialRating?: number;
  onClose?: () => void;
  onSaved?: () => void;
}) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const initialSnapshot = useRef("");
  const [data, setData] = useState<OrderReviewData | null>(null);
  const [rating, setRating] = useState(0);
  const [body, setBody] = useState("");
  const [tags, setTags] = useState<OrderReviewTag[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingPhotos, setUploadingPhotos] = useState(false);
  const [error, setError] = useState("");
  const [photoError, setPhotoError] = useState("");
  const [photoPaths, setPhotoPaths] = useState<string[]>([]);
  const [photoUrls, setPhotoUrls] = useState<string[]>([]);
  const [itemReviews, setItemReviews] = useState<Record<string, ItemReview>>({});
  const [showDiscard, setShowDiscard] = useState(false);
  const [showPrivacy, setShowPrivacy] = useState(false);
  const currentSnapshot = snapshot(rating, body, tags, photoPaths, itemReviews);
  const itemCount = data?.order.items.reduce((total, item) => total + item.quantity, 0) ?? 0;
  const featuredItem = data?.order.items.find((item) => item.image_url);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      if (dialog?.open) dialog.close();
    };
  }, []);

  useEffect(() => {
    let active = true;
    void fetch(`/api/orders/${orderId}/review`, { cache: "no-store" }).then(async (response) => {
      const result = await response.json() as OrderReviewData & { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not load this order review.");
      if (!active) return;
      setData(result);
      const requestedRating = Number(new URLSearchParams(window.location.search).get("rating"));
      const nextRating = result.review?.rating ?? (initialRating ?? (requestedRating >= 1 && requestedRating <= 5 ? requestedRating : 0));
      const nextBody = result.review?.body ?? "";
      const nextTags = result.review?.tags ?? [];
      const nextPhotoPaths = result.review?.photoPaths ?? [];
      const existing = new Map(result.productReviews.map((review) => [review.product_id, review]));
      const nextItemReviews = Object.fromEntries(result.order.items.map((item) => {
        const review = existing.get(item.product_id);
        return [item.product_id, { rating: review?.rating ?? 0, body: review?.body ?? "" }];
      }));
      setRating(nextRating);
      setBody(nextBody);
      setTags(nextTags);
      setPhotoPaths(nextPhotoPaths);
      setPhotoUrls(result.review?.photos ?? []);
      setItemReviews(nextItemReviews);
      initialSnapshot.current = snapshot(nextRating, nextBody, nextTags, nextPhotoPaths, nextItemReviews);
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : "Could not load this order review.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [initialRating, orderId]);

  function close() {
    if (onClose) onClose();
    else router.push(`/orders/${orderId}`);
  }

  function requestClose() {
    if (saving || uploadingPhotos) return;
    if (data && currentSnapshot !== initialSnapshot.current) setShowDiscard(true);
    else close();
  }

  function handleBackdropClick(event: MouseEvent<HTMLDialogElement>) {
    if (event.target === event.currentTarget) requestClose();
  }

  async function addPhotos(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    if (!files.length || !data) return;
    setPhotoError("");
    setUploadingPhotos(true);
    try {
      const { data: authData, error: authError } = await supabaseBrowser().auth.getUser();
      if (authError) throw authError;
      if (!authData.user) throw new Error("Sign in to add review photos.");

      let nextPaths = [...photoPaths];
      let nextUrls = [...photoUrls];
      const messages: string[] = [];
      for (const file of files) {
        if (nextPaths.length >= 3) {
          messages.push("You can add up to 3 photos.");
          break;
        }
        if (file.size > MAX_PHOTO_SIZE) {
          messages.push(`${file.name} is over 5 MB.`);
          continue;
        }
        if (!PHOTO_TYPES.includes(file.type)) {
          messages.push(`${file.name} is not a JPG, PNG or WEBP image.`);
          continue;
        }
        const extension = file.type === "image/jpeg" ? "jpg" : file.type.slice("image/".length);
        const path = `${authData.user.id}/${orderId}/${crypto.randomUUID()}.${extension}`;
        const { error: uploadError } = await supabaseBrowser().storage
          .from("review-images")
          .upload(path, file, { contentType: file.type, upsert: false });
        if (uploadError) {
          messages.push(`Could not upload ${file.name}: ${uploadError.message}`);
          continue;
        }
        nextPaths = [...nextPaths, path];
        nextUrls = [...nextUrls, supabaseBrowser().storage.from("review-images").getPublicUrl(path).data.publicUrl];
        setPhotoPaths(nextPaths);
        setPhotoUrls(nextUrls);
      }
      setPhotoError(messages.join(" "));
    } catch (reason) {
      setPhotoError(reason instanceof Error ? reason.message : "Could not upload review photos.");
    } finally {
      setUploadingPhotos(false);
    }
  }

  function removePhoto(index: number) {
    setPhotoPaths((current) => current.filter((_, photoIndex) => photoIndex !== index));
    setPhotoUrls((current) => current.filter((_, photoIndex) => photoIndex !== index));
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data || rating < 1 || rating > 5) {
      setError("Select a star rating to continue.");
      document.getElementById("cm-rshop-card")?.scrollIntoView({ block: "center" });
      return;
    }
    if (uploadingPhotos) return;
    setSaving(true);
    setError("");
    try {
      const { data: authData, error: authError } = await supabaseBrowser().auth.getUser();
      if (authError) throw authError;
      if (!authData.user) throw new Error("Sign in to save your review.");

      const productReviewPayload = data.order.items.map((item) => ({
        productId: item.product_id,
        rating: itemReviews[item.product_id]?.rating || null,
        body: itemReviews[item.product_id]?.body.trim() ?? "",
      }));
      const response = await fetch(`/api/orders/${orderId}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rating, body: body.trim(), tags, photoPaths, productReviews: productReviewPayload }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not save your review.");

      onSaved?.();
      close();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save your review.");
    } finally {
      setSaving(false);
    }
  }

  return <dialog
    ref={dialogRef}
    className="cm-rsheet"
    aria-labelledby="cm-rsheet-title"
    onClick={handleBackdropClick}
    onCancel={(event) => { event.preventDefault(); requestClose(); }}
  >
    <header className="cm-rhead">
      <button className="cm-rback" type="button" onClick={requestClose} aria-label="Back">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
      </button>
      <strong>Rate order</strong>
      <span />
    </header>
    {loading
      ? <Loader size={64} label="Loading your order…" className="cm-rloading" />
      : error && !data
        ? <section className="cm-rload-error" role="alert"><h2>Could not load this order</h2><p>{error}</p></section>
        : data && <>
          <div className="cm-rhero">
            {featuredItem?.image_url && <Image
              src={featuredItem.image_url}
              alt=""
              width={300}
              height={220}
              unoptimized
            />}
            <p>Order #{formatOrderNumber(data.order)}</p>
            <h1 id="cm-rsheet-title">How was your order?</h1>
            <span>{orderSourceLabel(data.order.vendor)} · {itemCount} {itemCount === 1 ? "item" : "items"}</span>
          </div>
          <form className="cm-rform" onSubmit={(event) => void save(event)}>
            <section className="cm-rsection" id="cm-rshop-card">
              <div className="cm-rsection-heading">
                <h2>{data.order.vendor?.department === "shop" ? "Rate your order" : "Rate the store"}</h2>
                <strong aria-live="polite">{RATING_WORDS[rating]}</strong>
              </div>
              <StarRating group="shop" label={data.order.vendor?.department === "shop" ? "your order" : "the store"} rating={rating} onChange={(value) => {
                setRating(value);
                setError("");
              }} />
              {error && <p className="cm-rerror" role="alert">{error}</p>}
              <h3>What stood out?</h3>
              <div className="cm-rtags">
                {REVIEW_TAGS.map((tag) => {
                  const selected = tags.includes(tag);
                  return <button
                    key={tag}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setTags((current) => {
                      if (current.includes(tag)) return current.filter((value) => value !== tag);
                      return current.length < ORDER_REVIEW_MAX_TAGS ? [...current, tag] : current;
                    })}
                  >{tag}</button>;
                })}
              </div>
              <label className="cm-rfield">
                <span><b>Add a comment</b><em>· Optional</em></span>
                <small>{body.length}/500</small>
                <textarea
                  rows={3}
                  maxLength={500}
                  placeholder="What did you enjoy? What could be better?"
                  value={body}
                  onChange={(event) => setBody(event.target.value)}
                />
              </label>
            </section>
            <section className="cm-rsection">
              <div className="cm-rsection-heading">
                <h2>Add photos</h2>
                <strong>{photoPaths.length ? `${photoPaths.length} of 3` : "Optional · up to 3"}</strong>
              </div>
              <input
                ref={fileRef}
                className="cm-rfile-input"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                onChange={(event) => void addPhotos(event)}
              />
              <div className="cm-rphotos">
                {photoUrls.map((url, index) => <div className="cm-rphoto" key={photoPaths[index]}>
                  <Image src={url} alt={`Review photo ${index + 1}`} width={88} height={88} unoptimized />
                  <button type="button" onClick={() => removePhoto(index)} aria-label={`Remove photo ${index + 1}`}>×</button>
                </div>)}
                {photoPaths.length < 3 && <button
                  className="cm-rphoto-add"
                  type="button"
                  aria-busy={uploadingPhotos}
                  data-loader={uploadingPhotos ? "true" : undefined}
                  disabled={uploadingPhotos}
                  onClick={() => fileRef.current?.click()}
                >
                  {uploadingPhotos ? <Loader size={24} label="Uploading…" className="fm-loader--button" /> : <><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.2" /></svg>Add</>}
                </button>}
              </div>
              {photoError && <p className="cm-rerror" role="alert">{photoError}</p>}
              <p className="cm-rhint">JPG, PNG or WEBP, up to 5 MB each.</p>
            </section>
            <section className="cm-rsection">
              <div className="cm-rsection-heading">
                <h2>Rate your items</h2>
                <strong>Optional</strong>
              </div>
              {data.order.items.map((item, index) => {
                const itemReview = itemReviews[item.product_id] ?? { rating: 0, body: "" };
                return <div className="cm-ritem" key={`${item.product_id}-${index}`}>
                  <div className="cm-ritem-heading">
                    <span className="cm-ritem-thumb">
                      {item.image_url && <Image src={item.image_url} alt="" width={56} height={56} unoptimized />}
                    </span>
                    <span><b>{displayProductName(item.name_snapshot)}</b><small>Qty {item.quantity}</small></span>
                    <strong>{RATING_WORDS[itemReview.rating]}</strong>
                  </div>
                  <StarRating
                    group={item.name_snapshot}
                    rating={itemReview.rating}
                    onChange={(value) => setItemReviews((current) => ({
                      ...current,
                      [item.product_id]: { ...itemReview, rating: value },
                    }))}
                  />
                  <label className="cm-rfield">
                    <span><b>Add a note</b><em>· Optional</em></span>
                    <small>{itemReview.body.length}/250</small>
                    <textarea
                      rows={2}
                      maxLength={250}
                      placeholder="Freshness, spice level, portion size…"
                      value={itemReview.body}
                      onChange={(event) => setItemReviews((current) => ({
                        ...current,
                        [item.product_id]: { ...itemReview, body: event.target.value },
                      }))}
                    />
                  </label>
                </div>;
              })}
              <p className="cm-rhint">
                Item ratings and notes appear on the item page. Your first name is shown with public reviews.{" "}
                <button type="button" onClick={() => setShowPrivacy(true)}>Privacy</button>
              </p>
            </section>
            <div className="cm-rfoot">
              <button className="cm-rsubmit" type="submit" disabled={saving || uploadingPhotos}>
                {saving ? "Saving review…" : "Submit review"}
              </button>
            </div>
          </form>
          {showDiscard && <div className="cm-rmodal-backdrop" role="presentation">
            <section className="cm-rmodal" role="alertdialog" aria-labelledby="cm-rdiscard-title" aria-describedby="cm-rdiscard-copy">
              <h2 id="cm-rdiscard-title">Discard your review?</h2>
              <p id="cm-rdiscard-copy">Your ratings, notes and photos won’t be saved.</p>
              <button className="cm-rsubmit" type="button" onClick={() => setShowDiscard(false)}>Keep editing</button>
              <button className="cm-rghost" type="button" onClick={close}>Discard</button>
            </section>
          </div>}
          {showPrivacy && <div className="cm-rmodal-backdrop" role="presentation">
            <section className="cm-rmodal" role="dialog" aria-labelledby="cm-rprivacy-title" aria-describedby="cm-rprivacy-copy">
              <h2 id="cm-rprivacy-title">Reviews and privacy</h2>
              <p id="cm-rprivacy-copy">Your order rating, comment and photos are shown publicly under your first name {data.order.vendor?.department === "shop" ? "with your review" : `on ${orderSourceLabel(data.order.vendor)}`}. Item ratings and notes appear on each item’s page.</p>
              <button className="cm-rsubmit" type="button" onClick={() => setShowPrivacy(false)}>Got it</button>
            </section>
          </div>}
        </>}
  </dialog>;
}
