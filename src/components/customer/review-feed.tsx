import Image from "next/image";
import Link from "next/link";

type Review = {
  rating: number;
  body: string;
  createdAt: string;
  photos?: string[];
};

export function ReviewFeed({
  title,
  description,
  backHref,
  backLabel,
  averageRating,
  reviewCount,
  reviews,
}: {
  title: string;
  description: string;
  backHref: string;
  backLabel: string;
  averageRating: number;
  reviewCount: number;
  reviews: Review[];
}) {
  return <section className="cm-reviews-page">
    <Link href={backHref} className="cm-page-back"><span aria-hidden>{"<"}</span> {backLabel}</Link>
    <header className="cm-reviews-heading">
      <p className="cm-eyebrow">Verified order reviews</p>
      <h1>{title}</h1>
      <p>{description}</p>
      <div className="cm-reviews-summary">
        <strong>★ {reviewCount ? averageRating.toFixed(1) : "—"}</strong>
        <span>{reviewCount} {reviewCount === 1 ? "review" : "reviews"}</span>
      </div>
    </header>
    {reviews.length ? <div className="cm-review-list">
      {reviews.map((review, index) => <article className="cm-review-card-entry" key={`${review.createdAt}-${index}`}>
        <div className="cm-review-entry-heading">
          <strong aria-label={`${review.rating} out of 5 stars`}>{"★".repeat(review.rating)}{"☆".repeat(5 - review.rating)}</strong>
          <span>{new Intl.DateTimeFormat("en-ZA", { day: "numeric", month: "short", year: "numeric" }).format(new Date(review.createdAt))}</span>
        </div>
        {review.body && <p>{review.body}</p>}
        {review.photos?.length ? <div className="cm-review-entry-photos">
          {review.photos.map((photo, photoIndex) => <Image key={`${photo}-${photoIndex}`} src={photo} alt="Photo attached to a verified review" width={112} height={112} unoptimized />)}
        </div> : null}
        <span className="cm-review-verified">Verified order</span>
      </article>)}
    </div> : <section className="cm-empty-state">
      <span className="cm-empty-icon" aria-hidden>☆</span>
      <h2>No reviews yet</h2>
      <p>After a completed order, customers can share a rating and review here.</p>
    </section>}
  </section>;
}
