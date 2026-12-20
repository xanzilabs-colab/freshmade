"use client";

import { useState } from "react";
import { zar } from "@/lib/money";

export type DriverHistoryRecord = {
  id: string;
  title: string;
  subtitle: string;
  date: string;
  items: string[];
  address?: string | null;
  status: string;
  amountCents?: number | null;
};

type HistoryCategory = "orders" | "parcels" | "shop-runs" | "errands";

const categories: { id: HistoryCategory; label: string; empty: string }[] = [
  { id: "orders", label: "Orders", empty: "Completed orders will show here." },
  { id: "parcels", label: "Parcels", empty: "Completed parcels will show here." },
  { id: "shop-runs", label: "Shop Runs", empty: "Completed Shop Runs will show here." },
  { id: "errands", label: "Errands", empty: "Completed errands will show here." },
];

export function DriverHistoryTabs({ records }: {
  records: Record<HistoryCategory, DriverHistoryRecord[]>;
}) {
  const [selected, setSelected] = useState<HistoryCategory>("orders");
  const currentCategory = categories.find((category) => category.id === selected)!;
  const currentRecords = records[selected];

  return <>
    <div className="driver-delivery-tabs driver-history-tabs" role="group" aria-label="Delivery history category">
      {categories.map((category) => <button
        key={category.id}
        type="button"
        aria-pressed={selected === category.id}
        onClick={() => setSelected(category.id)}
      >
        <span className="driver-delivery-tab-label">{category.label}</span>
        <span className="driver-delivery-tab-count">{records[category.id].length}</span>
      </button>)}
    </div>
    <section className="driver-section" aria-live="polite">
      <div className="driver-section-heading">
        <h2>{currentCategory.label}</h2>
        <span>{currentRecords.length} completed</span>
      </div>
      {currentRecords.length ? currentRecords.map((record) => <article className="driver-card driver-history-card" key={record.id}>
        <div className="driver-job-head">
          <div>
            <b>{record.title}</b>
            <small>{record.subtitle} · <time>{new Intl.DateTimeFormat("en-ZA", { dateStyle: "medium", timeStyle: "short" }).format(new Date(record.date))}</time></small>
          </div>
          {record.amountCents !== undefined && record.amountCents !== null && <span className="driver-earn">{zar(record.amountCents)}<small>demo estimate</small></span>}
        </div>
        {record.address && <p className="driver-sub">{record.address}</p>}
        {record.items.length > 0 && <div className="driver-items">{record.items.map((item, index) => <div key={`${record.id}-${index}`}>{item}</div>)}</div>}
        <span className="driver-chip driver-chip-green">{record.status}</span>
      </article>) : <div className="driver-card driver-empty">
        <span className="driver-empty-icon" aria-hidden="true">↻</span>
        <h3>No {currentCategory.label.toLowerCase()} yet</h3>
        <p>{currentCategory.empty}</p>
      </div>}
    </section>
  </>;
}
