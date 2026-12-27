import type { GroupKey } from "./types";

export interface FilterDef {
  key: string;
  label: string;
  options?: string[];
}

const common: FilterDef[] = [{ key: "brand", label: "Brand" }];

export const FILTERS: Record<GroupKey, FilterDef[]> = {
  all: common,
  groceries: [...common, { key: "size", label: "Size" },
    { key: "dietary", label: "Dietary", options: ["Halaal", "Vegetarian", "Sugar free"] }],
  butchery: [
    { key: "weight", label: "Weight", options: ["500 g", "1 kg", "2 kg", "5 kg+"] },
    { key: "state", label: "Fresh or frozen", options: ["Fresh", "Frozen"] },
    { key: "prep", label: "Preparation", options: ["Plain", "Marinated"] },
    { key: "cut", label: "Cut style", options: ["Whole", "Cubed", "Sliced", "Minced"] },
    { key: "dietary", label: "Dietary", options: ["Halaal"] },
  ],
  drinks: [...common, { key: "pack", label: "Pack", options: ["Single", "6 pack", "Case"] },
    { key: "size", label: "Size" }, { key: "sugar", label: "Sugar", options: ["Original", "No sugar"] }],
  liquor: [...common, { key: "packaging", label: "Packaging", options: ["Bottle", "Can", "Box"] },
    { key: "pack", label: "Pack", options: ["Single", "6 pack", "Case"] }, { key: "size", label: "Volume" },
    { key: "sweetness", label: "Sweetness", options: ["Dry", "Semi-sweet", "Sweet"] }],
  hubbly: [...common, { key: "flavour", label: "Flavour" }, { key: "size", label: "Size" }],
  livestock: [{ key: "animal", label: "Animal" }, { key: "weight", label: "Weight" }],
  markets: common,
  "motor-care": common,
  electronics: common,
};

export type Selected = Record<string, string[]>;
export interface Filterable {
  attributes?: Record<string, string | string[] | undefined>;
}

const values = (value: string | string[] | undefined) =>
  value === undefined ? [] : Array.isArray(value) ? value : [value];

export function applyFilters<T extends Filterable>(items: T[], selected: Selected): T[] {
  return items.filter((product) => Object.entries(selected).every(([key, wanted]) =>
    wanted.length === 0 || values(product.attributes?.[key]).some((value) => wanted.includes(value))));
}

export function availableOptions(items: Filterable[], filter: FilterDef): string[] {
  const found = new Set(items.flatMap((product) => values(product.attributes?.[filter.key])));
  return filter.options ? filter.options.filter((option) => found.has(option)) : [...found].sort();
}
