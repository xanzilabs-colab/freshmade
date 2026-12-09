type CategoryIconProps = {
  name?: string | null;
  className?: string;
};

function iconKind(name: string | null | undefined) {
  const category = name?.toLowerCase() ?? "";
  if (category.includes("kota")) return "kotas";
  if (category.includes("hot") || category.includes("fast food") || category.includes("burger") || category.includes("pizza") || category.includes("grill") || category.includes("restaurant") || category.includes("takeaway")) return "hot";
  if (category.includes("bake") || category.includes("bread") || category.includes("cake") || category.includes("dessert") || category.includes("ice cream")) return "bakes";
  if (category.includes("livestock") || category.includes("meat")) return "livestock";
  if (category.includes("chicken") || category.includes("seafood") || category.includes("butcher")) return "livestock";
  if (category.includes("garden") || category.includes("fresh") || category.includes("produce") || category.includes("fruit") || category.includes("salad")) return "produce";
  if (category.includes("drink") || category.includes("snack") || category.includes("coffee") || category.includes("liquor")) return "drinks";
  if (category === "all") return "all";
  return "food";
}

export function CategoryIcon({ name, className = "h-5 w-5" }: CategoryIconProps) {
  const kind = iconKind(name);
  return <svg className={className} width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {kind === "kotas" && <><path d="M4 10a8 5.5 0 0 1 16 0z" /><path d="M3 13h18M5 13l1.5 3 2-3 2 3 2-3 2 3 2-3M5 19h14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z" /></>}
    {kind === "hot" && <><path d="M3 12h18a9 9 0 0 1-18 0Z" /><path d="M8 8c0-1.5 1.5-1.5 1.5-3M13 8c0-1.5 1.5-1.5 1.5-3" /></>}
    {kind === "bakes" && <><path d="M4 13c0-4.2 3.6-7.5 8-7.5s8 3.3 8 7.5v5H4z" /><path d="M8 11c.5-1.2 1.2-2 2.2-2.6M12 10c.5-1.2 1.2-2 2.2-2.6M7 15h.01M12 15h.01M17 15h.01" /></>}
    {kind === "produce" && <><path d="M20 4C11 4 5 7.3 5 13c0 3.3 2.5 5.5 5.5 5.5C16.2 18.5 20 12.5 20 4Z" /><path d="M4 21c2.5-5.5 6-8.5 11-11" /><path d="M12.5 8.5c.2-2-1.1-3.4-3-4" /></>}
    {kind === "livestock" && <><path d="M5 10 3 7l4 1 2-2h6l2 2 4-1-2 3v6a2 2 0 0 1-2 2h-1v2h-2v-2h-4v2H8v-2H7a2 2 0 0 1-2-2z" /><path d="M9 11h.01M15 11h.01M10 15c1.2.8 2.8.8 4 0" /></>}
    {kind === "drinks" && <><path d="M5 4h14l-1.3 15H6.3L5 4Z" /><path d="M7 8h10M9 4V2m6 2V2M9 12h6" /></>}
    {kind === "all" && <><rect x="4" y="4" width="6" height="6" rx="1" /><rect x="14" y="4" width="6" height="6" rx="1" /><rect x="4" y="14" width="6" height="6" rx="1" /><rect x="14" y="14" width="6" height="6" rx="1" /></>}
    {kind === "food" && <><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="4.5" /><path d="M4 4v5m-2-5v3m4-3v3M20 4v6m0 0c-1.5 0-2.5-1-2.5-2.5V4" /></>}
  </svg>;
}
