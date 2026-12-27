"use client";

interface Chip {
  id: string;
  name: string;
}

export function DepartmentHeader(props: {
  title: string;
  categories: Chip[];
  activeId: string | null;
  onBack: () => void;
  onCategory: (id: string | null) => void;
  onFilter: () => void;
}) {
  return <header className="cm-shop-department-header">
    <div className="cm-shop-department-titlebar">
      <button type="button" onClick={props.onBack} aria-label="Back" className="cm-shop-header-back">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>
      </button>
      <h1>{props.title}</h1>
    </div>
    <nav className="cm-shop-taxonomy-chips" aria-label="Categories and filters">
      <button type="button" className="cm-shop-inline-filter" onClick={() => props.onFilter()}>Filter &amp; sort</button>
      {props.categories.length > 0 && <>
        <button type="button" className={!props.activeId ? "is-active" : ""} onClick={() => props.onCategory(null)}>All</button>
        {props.categories.map((category) => <button key={category.id} type="button"
          className={props.activeId === category.id ? "is-active" : ""} onClick={() => props.onCategory(category.id)}>{category.name}</button>)}
      </>}
    </nav>
  </header>;
}
