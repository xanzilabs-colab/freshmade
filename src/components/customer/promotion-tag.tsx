type PromotionTagProps = {
  label: string;
  variant?: "offer" | "popular";
};

export function PromotionTag({ label, variant = "offer" }: PromotionTagProps) {
  return <span className={`cm-promotion-tag cm-promotion-tag--${variant}`}>{label}</span>;
}
