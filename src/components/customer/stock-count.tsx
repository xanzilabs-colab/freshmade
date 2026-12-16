export function StockCount({ count, nearby = false }: { count: number; nearby?: boolean }) {
  const level = count === 0 ? "out" : count <= 2 ? "low" : count <= 5 ? "limited" : "good";
  const label = count === 0
    ? nearby ? "Out of stock nearby" : "Out of stock"
    : `${count} in stock${nearby ? " nearby" : ""}`;
  return <span className={`cm-stock-count cm-stock-count--${level}`} aria-label={label}>{label}</span>;
}
