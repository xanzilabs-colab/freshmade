import Image from "next/image";
import Link from "next/link";
import styles from "./review-feed.module.css";

type Review = {
  rating: number;
  body: string;
  createdAt: string;
  photos?: string[];
};

const reviewDateFormatter = new Intl.DateTimeFormat("en-ZA", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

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
  const roundedRating = Math.max(0, Math.min(5, Math.round(averageRating)));

  return <section className={styles.page}>
    <Link href={backHref} className={styles.back}>
      <span className={styles.backIcon} aria-hidden="true">←</span>
      <span>Back to {backLabel}</span>
    </Link>
    <header className={styles.heading}>
      <div className={styles.intro}>
        <p className={styles.eyebrow}>Customer reviews</p>
        <h1>{title}</h1>
        <p className={styles.description}>{description}</p>
      </div>
      <div className={styles.summary}>
        <strong className={styles.score}>{reviewCount ? averageRating.toFixed(1) : "—"}</strong>
        <div className={styles.summaryDetails}>
          <span className={styles.summaryStars} role="img" aria-label={reviewCount ? `${averageRating.toFixed(1)} out of 5 stars` : "No reviews yet"}>
            {Array.from({ length: 5 }, (_, index) => <span className={index < roundedRating ? styles.activeStar : styles.mutedStar} key={index}>★</span>)}
          </span>
          <span className={styles.summaryCount}>{reviewCount} {reviewCount === 1 ? "review" : "reviews"}</span>
          <span className={styles.summaryCaption}>From completed orders</span>
        </div>
      </div>
    </header>
    <div className={styles.listHeading}>
      <h2>Reviews</h2>
      <span>{reviewCount} {reviewCount === 1 ? "customer" : "customers"}</span>
    </div>
    {reviews.length ? <div className={styles.list}>
      {reviews.map((review, index) => {
        const rating = Math.max(0, Math.min(5, Math.round(review.rating)));
        return <article className={styles.review} key={`${review.createdAt}-${index}`}>
          <div className={styles.reviewHeader}>
            <div className={styles.reviewMeta}>
              <span className={styles.reviewStars} role="img" aria-label={`${rating} out of 5 stars`}>
                {Array.from({ length: 5 }, (_, starIndex) => <span className={starIndex < rating ? styles.activeStar : styles.mutedStar} key={starIndex}>★</span>)}
              </span>
              <time dateTime={review.createdAt}>{reviewDateFormatter.format(new Date(review.createdAt))}</time>
            </div>
            <span className={styles.verified}><span aria-hidden="true">✓</span> Verified order</span>
          </div>
          {review.body && <p className={styles.body}>{review.body}</p>}
          {review.photos?.length ? <div className={styles.photos}>
            {review.photos.map((photo, photoIndex) => <Image className={styles.photo} key={`${photo}-${photoIndex}`} src={photo} alt="Photo attached to a verified review" width={112} height={112} unoptimized />)}
          </div> : null}
        </article>;
      })}
    </div> : <div className={styles.empty}>
      <span className={styles.emptyIcon} aria-hidden="true">☆</span>
      <h2>No reviews yet</h2>
      <p>Once a customer completes an order, their rating and feedback will appear here.</p>
    </div>}
  </section>;
}
