export function StockCount({ count, nearby = false }: { count: number; nearby?: boolean }) {
  void nearby;
  const level = count === 0 ? "out" : count <= 2 ? "low" : count <= 5 ? "limited" : "good";
  const label = count === 0 ? "Out of stock" : `${count} in stock`;
  return <span className={`cm-stock-count cm-stock-count--${level}`} aria-label={label}>{label}</span>;
}
