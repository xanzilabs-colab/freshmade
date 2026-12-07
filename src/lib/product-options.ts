export type ProductOption = {
  id: string;
  name: string;
  price_delta_cents: number;
  sort_order?: number;
};

export type ProductOptionGroup = {
  id: string;
  name: string;
  selection_type: "single" | "multiple";
  is_required: boolean;
  max_selections: number | null;
  sort_order?: number;
  product_options: ProductOption[];
};

export type OptionSnapshot = {
  group_name: string;
  options: { option_id?: string; name: string; price_delta_cents: number }[];
};

export function resolveProductOptions(groups: ProductOptionGroup[], optionIds: string[]) {
  const selectedIds = new Set(optionIds);
  if (selectedIds.size !== optionIds.length) throw new Error("Remove duplicate item choices and try again.");

  const snapshots: OptionSnapshot[] = [];
  let priceDeltaCents = 0;
  const matchedIds = new Set<string>();

  for (const group of groups) {
    const selected = group.product_options.filter((option) => selectedIds.has(option.id));
    if (group.is_required && selected.length === 0) throw new Error(`Choose an option for ${group.name}.`);
    if (group.selection_type === "single" && selected.length > 1) throw new Error(`Choose one option for ${group.name}.`);
    if (group.max_selections !== null && selected.length > group.max_selections) {
      throw new Error(`Choose no more than ${group.max_selections} options for ${group.name}.`);
    }

    if (selected.length) {
      snapshots.push({
        group_name: group.name,
        options: selected.map((option) => ({ option_id: option.id, name: option.name, price_delta_cents: option.price_delta_cents })),
      });
      selected.forEach((option) => {
        priceDeltaCents += option.price_delta_cents;
        matchedIds.add(option.id);
      });
    }
  }

  if (matchedIds.size !== selectedIds.size) throw new Error("One or more choices are no longer available. Reopen this item and choose again.");
  return { priceDeltaCents, snapshot: snapshots };
}

export function cartLineKey(productId: string, optionIds: string[]) {
  return `${productId}:${[...optionIds].sort().join(",")}`;
}

export function optionSummary(snapshot: OptionSnapshot[]) {
  return snapshot.map((group) => `${group.group_name}: ${group.options.map((option) => option.name).join(", ")}`).join(" · ");
}
