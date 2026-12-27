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
  return <header className="cm-shop-department-header">
    <div className="cm-shop-department-titlebar">
      <button type="button" onClick={props.onBack} aria-label="Back" className="cm-shop-header-back">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>
      </button>
      <h1>{props.title}</h1>
      <button type="button" onClick={props.onSearch} className="cm-shop-header-search">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.5 4.5" /></svg>
        <span>Search</span>
      </button>
    </div>
    {props.categories.length > 0 && <nav className="cm-shop-taxonomy-chips" aria-label="Categories">
      <button type="button" className={!props.activeId ? "is-active" : ""} onClick={() => props.onCategory(null)}>All</button>
      {props.categories.map((category) => <button key={category.id} type="button"
        className={props.activeId === category.id ? "is-active" : ""} onClick={() => props.onCategory(category.id)}>{category.name}</button>)}
    </nav>}
    <div className={`cm-shop-filter-chip-slot${tucked ? " is-tucked" : ""}`} aria-hidden={tucked}>
      <nav className="cm-shop-filter-chips" aria-label="Filters">
      <button type="button" onClick={() => props.onFilter()} tabIndex={tucked ? -1 : 0}>Filter &amp; sort</button>
      {props.quickFilters.map((filter) => <button key={filter.key} type="button" className={filter.count > 0 ? "has-selection" : ""}
        onClick={() => props.onFilter(filter.key)} tabIndex={tucked ? -1 : 0}>{filter.label}{filter.count > 0 ? ` (${filter.count})` : ""}</button>)}
      </nav>
    </div>
  </header>;
}
