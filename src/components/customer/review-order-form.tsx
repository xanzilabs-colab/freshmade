"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from "react";
import { useRouter } from "next/navigation";
import { ORDER_REVIEW_MAX_TAGS, type OrderReviewTag } from "@/lib/order-review-tags";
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

const RATING_WORDS = ["Tap a star", "Bad", "Not great", "Okay", "Good", "Loved it!"];
const GOOD_TAGS = ["Tasty", "Fresh", "Good portion", "Well packed", "On time", "Friendly driver"] as const;
const POOR_TAGS = ["Cold food", "Late", "Small portion", "Wrong item", "Spilled", "Not fresh"] as const;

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
  const [data, setData] = useState<OrderReviewData | null>(null);
  const [rating, setRating] = useState(0);
  const [body, setBody] = useState("");
  const [tags, setTags] = useState<OrderReviewTag[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [photoPaths, setPhotoPaths] = useState<string[]>([]);
  const [itemReviews, setItemReviews] = useState<Record<string, { rating: number; body: string }>>({});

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
      setRating(result.review?.rating ?? (initialRating ?? (requestedRating >= 1 && requestedRating <= 5 ? requestedRating : 0)));
      setBody(result.review?.body ?? "");
      setTags(result.review?.tags ?? []);
      setPhotoPaths(result.review?.photoPaths ?? []);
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
  }, [initialRating, orderId]);

  function close() {
    if (onClose) onClose();
    else router.push(`/orders/${orderId}`);
  }

  function handleBackdropClick(event: MouseEvent<HTMLDialogElement>) {
    if (event.target === event.currentTarget) close();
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
    try {
      const { data: authData, error: authError } = await supabaseBrowser().auth.getUser();
      if (authError) throw authError;
      if (!authData.user) throw new Error("Sign in to save your review.");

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

      setData((current) => current ? {
        ...current,
        review: {
          rating,
          body,
          tags,
          photoPaths,
          photos: current.review?.photos ?? [],
        },
      } : current);
      setMessage("Your review has been saved. Thank you!");
      onSaved?.();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save your review.");
    } finally {
      setSaving(false);
    }
  }

  const tagOptions = rating > 0 && rating <= 3 ? POOR_TAGS : GOOD_TAGS;
  const image = data?.order.items[0]?.image_url;

  return <dialog
    ref={dialogRef}
    className="cm-rsheet"
    aria-labelledby="cm-rsheet-title"
    onClick={handleBackdropClick}
    onCancel={(event) => { event.preventDefault(); close(); }}
  >
    <div className="cm-rgrip" aria-hidden="true" />
    <button className="cm-rclose" type="button" onClick={close} aria-label="Close review">×</button>
    {loading
      ? <p className="cm-rloading" role="status">Loading your order…</p>
      : error && !data
        ? <section className="cm-rload-error" role="alert"><h2>Could not load this order</h2><p>{error}</p></section>
        : data && <>
          {image && <Image className="cm-rdish" src={image} alt="" width={300} height={220} unoptimized />}
          <h2 id="cm-rsheet-title">Rate your order</h2>
          <p className="cm-rsubtitle">{data.order.vendor?.business_name ?? "Local shop"} · Order #{data.order.number}</p>
          <form onSubmit={(event) => void save(event)}>
            <div className="cm-rsheet-stars" role="group" aria-label="Rate your order from 1 to 5 stars">
              {[1, 2, 3, 4, 5].map((value) => <button
                key={value}
                type="button"
                className={value <= rating ? "is-selected" : ""}
                aria-label={`${value} ${value === 1 ? "star" : "stars"}`}
                aria-pressed={rating === value}
                onClick={() => {
                  if (rating && (rating <= 3) !== (value <= 3)) setTags([]);
                  setRating(value);
                }}
              >★</button>)}
            </div>
            <p className="cm-rword" aria-live="polite">{RATING_WORDS[rating]}</p>
            {rating > 0 && <div className="cm-rchips" aria-label="What stood out?">
              {tagOptions.map((tag) => {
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
            </div>}
            <textarea
              className="cm-rcomment"
              rows={3}
              maxLength={300}
              aria-label="Your review"
              placeholder="Tell others what you thought (optional)"
              value={body}
              onChange={(event) => setBody(event.target.value)}
            />
            {error && <p className="cm-rerror" role="alert">{error}</p>}
            {message && <p className="cm-rmessage" role="status">{message}</p>}
            <button className="cm-rsheet-submit" type="submit" disabled={saving || rating < 1}>
              {saving ? "Saving review…" : "Submit review"}
            </button>
          </form>
        </>}
  </dialog>;
}
