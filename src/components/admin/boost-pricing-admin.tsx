"use client";

import { useState } from "react";

type Pricing = {
  id: string;
  option_type: "hours" | "days" | "bundle" | "custom_per_day";
  label: string;
  duration_hours: number | null;
  duration_days: number | null;
  price_cents: number;
  discount_from_days: number | null;
  discount_percent: number;
  is_active: boolean;
};

export function BoostPricingAdmin({ initialPricing }: { initialPricing: Pricing[] }) {
  const [pricing, setPricing] = useState(initialPricing);
  const [saving, setSaving] = useState(false);

  const save = async (option: Pricing) => {
    setSaving(true);
    await fetch("/api/admin/boost-pricing", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: option.id,
        optionType: option.option_type,
        label: option.label,
        durationHours: option.duration_hours,
        durationDays: option.duration_days,
        priceCents: option.price_cents,
        discountFromDays: option.discount_from_days,
        discountPercent: option.discount_percent,
        isActive: option.is_active,
      }),
    });
    setSaving(false);
  };

  const update = (id: string, patch: Partial<Pricing>) =>
    setPricing((current) => current.map((option) => option.id === id ? { ...option, ...patch } : option));

  return <div className="grid gap-3">
    {pricing.map((option) => <section className="card p-4" key={option.id}>
      <div className="grid gap-2">
        <label>Label<input className="field" value={option.label} onChange={(event) => update(option.id, { label: event.target.value })} /></label>
        <label>Price cents<input className="field" type="number" value={option.price_cents} onChange={(event) => update(option.id, { price_cents: event.target.valueAsNumber })} /></label>
        <label>Discount from days<input className="field" type="number" value={option.discount_from_days ?? ""} onChange={(event) => update(option.id, { discount_from_days: event.target.value ? event.target.valueAsNumber : null })} /></label>
        <label>Discount percent<input className="field" type="number" value={option.discount_percent} onChange={(event) => update(option.id, { discount_percent: event.target.valueAsNumber })} /></label>
        <label><input type="checkbox" checked={option.is_active} onChange={(event) => update(option.id, { is_active: event.target.checked })} /> Active</label>
        <button className="btn" type="button" disabled={saving} onClick={() => void save(option)}>Save</button>
      </div>
    </section>)}
  </div>;
}
