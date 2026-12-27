"use client";

import { useEffect, useState } from "react";
import { canManageManualMenu } from "@/lib/vendor-menu-policy";
import { BUTCHERY_VENDOR_SUBCATEGORIES } from "@/lib/shop/taxonomy";
import { ELECTRONICS_ACCESSORY_GROUPS } from "@/lib/electronics-taxonomy";

type Category = { id: string; slug: string; name: string; parent_id: string | null };

export function VendorSignupCategoryFields({
  value,
  onChange,
  categoryIds = [],
  onCategoryIdsChange,
}: {
  value: string;
  onChange: (categoryId: string) => void;
  categoryIds?: string[];
  onCategoryIdsChange?: (categoryIds: string[]) => void;
}) {
  const [categories, setCategories] = useState<Category[]>([]);
  const [subcategories, setSubcategories] = useState<Category[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void fetch("/api/vendor/auth/signup/categories", { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json() as { categories?: Category[]; subcategories?: Category[]; error?: string };
        if (!response.ok) throw new Error(result.error ?? "Could not load shop categories.");
        if (active) {
          setCategories(result.categories ?? []);
          setSubcategories(result.subcategories ?? []);
        }
      })
      .catch((reason) => {
        if (active) setError(reason instanceof Error ? reason.message : "Could not load shop categories.");
      });
    return () => { active = false; };
  }, []);

  const selected = categories.find((category) => category.id === value);
  const manualMenuAllowed = selected ? canManageManualMenu([selected.slug]) : null;
  const isButchery = selected?.slug === "butchery" || selected?.slug === "butcheries";
  const butcherySubcategories = isButchery
    ? subcategories.filter((category) => category.parent_id === selected.id)
      .filter((category) => BUTCHERY_VENDOR_SUBCATEGORIES.some((item) => item.slug === category.slug))
    : [];
  const isElectronics = selected?.slug === "electronics-accessories";
  const electronicsSubcategories = isElectronics
    ? subcategories.filter((category) => category.parent_id === selected.id)
      .filter((category) => ELECTRONICS_ACCESSORY_GROUPS.some((item) => item.slug === category.slug))
    : [];
  const toggleSubcategory = (categoryId: string) => {
    if (!onCategoryIdsChange) return;
    onCategoryIdsChange(categoryIds.includes(categoryId)
      ? categoryIds.filter((id) => id !== categoryId)
      : [...categoryIds, categoryId]);
  };

  return <>
    <label className="block text-sm font-semibold">Main shop category
      <select className="field mt-1" required value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">Choose your main category</option>
        {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
      </select>
    </label>
    {isButchery && <fieldset className="vendor-butchery-subcategories">
      <legend>What will you sell?</legend>
      <p>Choose all that apply.</p>
      {butcherySubcategories.map((category) => {
        const copy = BUTCHERY_VENDOR_SUBCATEGORIES.find((item) => item.slug === category.slug);
        const checked = categoryIds.includes(category.id);
        return <label className="vendor-butchery-subcategory" key={category.id}>
          <span><strong>{copy?.name ?? category.name}</strong><small>{copy?.hint}</small></span>
          <input
            type="checkbox"
            checked={checked}
            onChange={() => toggleSubcategory(category.id)}
            aria-label={`${copy?.name ?? category.name}: ${copy?.hint ?? ""}`}
          />
        </label>;
      })}
    </fieldset>}
    {isElectronics && <fieldset className="vendor-butchery-subcategories">
      <legend>Electronics &amp; Accessories categories</legend>
      <p>Choose all product groups your shop will sell.</p>
      {electronicsSubcategories.map((category) => {
        const group = ELECTRONICS_ACCESSORY_GROUPS.find((item) => item.slug === category.slug);
        const checked = categoryIds.includes(category.id);
        return <label className="vendor-butchery-subcategory" key={category.id}>
          <span><strong>{group?.name ?? category.name}</strong><small>{group?.productTypes.join(", ")}</small></span>
          <input
            type="checkbox"
            checked={checked}
            onChange={() => toggleSubcategory(category.id)}
            aria-label={`${group?.name ?? category.name}: ${group?.productTypes.join(", ") ?? ""}`}
          />
        </label>;
      })}
    </fieldset>}
    {error && <p role="alert" className="text-sm text-[var(--danger)]">{error}</p>}
    {manualMenuAllowed === false && <p role="status" className="text-sm text-[var(--text-2)]">
      You will add products from the shop catalogue.
    </p>}
  </>;
}
