"use client";

import { useHideOnScroll } from "@/lib/shop/useHideOnScroll";

interface Chip {
  id: string;
  name: string;
}

export function DepartmentHeader(props: {
  title: string;
  categories: Chip[];
  activeId: string | null;
  quickFilters: { key: string; label: string; count: number }[];
  onBack: () => void;
  onSearch: () => void;
  onCategory: (id: string | null) => void;
  onFilter: (key?: string) => void;
}) {
  const tucked = useHideOnScroll();
  const chip = (active: boolean) =>
    `shrink-0 rounded-full border px-4 h-9 text-sm font-semibold ${active
      ? "bg-[#006060] text-white border-[#006060]"
      : "bg-white text-[#0F2D2D] border-slate-200"}`;
  return <header className="sticky top-0 z-30 border-b border-slate-100 bg-white pt-[env(safe-area-inset-top)]">
    <div className="flex h-12 items-center gap-3 px-4">
      <button type="button" onClick={props.onBack} aria-label="Back" className="h-10 w-10 text-xl">&larr;</button>
      <h1 className="flex-1 truncate text-lg font-bold">{props.title}</h1>
      <button type="button" onClick={props.onSearch} className="h-10 px-2 text-sm font-semibold">Search</button>
    </div>
    {props.categories.length > 0 && <nav className="flex gap-2 overflow-x-auto px-4 pb-2" aria-label="Categories">
      <button type="button" className={chip(!props.activeId)} onClick={() => props.onCategory(null)}>All</button>
      {props.categories.map((category) => <button key={category.id} type="button"
        className={chip(props.activeId === category.id)} onClick={() => props.onCategory(category.id)}>{category.name}</button>)}
    </nav>}
    {!tucked && <div className="flex gap-2 overflow-x-auto px-4 pb-2" aria-label="Filters">
      <button type="button" className={chip(false)} onClick={() => props.onFilter()}>Filter &amp; sort</button>
      {props.quickFilters.map((filter) => <button key={filter.key} type="button" className={chip(filter.count > 0)}
        onClick={() => props.onFilter(filter.key)}>{filter.label}{filter.count > 0 ? ` (${filter.count})` : ""}</button>)}
    </div>}
  </header>;
}
