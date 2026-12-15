"use client";

import { useEffect, useState } from "react";
import { canManageManualMenu } from "@/lib/vendor-menu-policy";

type Category = { id: string; slug: string; name: string };

export function VendorSignupCategoryFields({
  value,
  onChange,
}: {
  value: string;
  onChange: (categoryId: string) => void;
}) {
  const [categories, setCategories] = useState<Category[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void fetch("/api/vendor/auth/signup/categories", { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json() as { categories?: Category[]; error?: string };
        if (!response.ok) throw new Error(result.error ?? "Could not load shop categories.");
        if (active) setCategories(result.categories ?? []);
      })
      .catch((reason) => {
        if (active) setError(reason instanceof Error ? reason.message : "Could not load shop categories.");
      });
    return () => { active = false; };
  }, []);

  const selected = categories.find((category) => category.id === value);
  const manualMenuAllowed = selected ? canManageManualMenu([selected.slug]) : null;

  return <>
    <label className="block text-sm font-semibold">Main shop category
      <select className="field mt-1" required value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">Choose your main category</option>
        {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
      </select>
    </label>
    {error && <p role="alert" className="text-sm text-[var(--danger)]">{error}</p>}
    {manualMenuAllowed !== null && <p role="status" className="text-sm text-[var(--text-2)]">
      {manualMenuAllowed
        ? "You can create menu items manually."
        : "You will add products from the shop catalogue."}
    </p>}
  </>;
}
