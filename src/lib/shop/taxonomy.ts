import type { GroupKey } from "./types";

export const GROUP_ORDER: GroupKey[] = [
  "all", "groceries", "butchery", "drinks", "liquor", "hubbly", "livestock", "markets", "motor-care", "electronics",
];

export const BUTCHERY_VENDOR_SUBCATEGORIES = [
  { slug: "red-meat", name: "Red Meat", hint: "Beef, lamb, mutton, pork, mince" },
  { slug: "poultry", name: "Chicken & Poultry", hint: "Whole chickens and portions" },
  { slug: "braai-wors", name: "Braai, Wors & Biltong", hint: "Braai packs, sausages, biltong" },
  { slug: "offal", name: "Offal & Traditional", hint: "Mogodu, liver, maotwana, heads" },
] as const;

export const BUTCHERY_TREE: Record<string, string[]> = {
  "Braai Packs": [],
  Beef: ["Steak", "Stew Cuts", "Ribs & Short Rib", "Roasts"],
  Chicken: ["Whole", "Portions", "Wings", "Gizzards & Feet"],
  Pork: ["Chops", "Ribs", "Belly"],
  "Lamb & Mutton": ["Chops", "Stew Cuts", "Leg & Shoulder"],
  "Boerewors & Sausages": ["Boerewors", "Sausages & Russians"],
  "Mince & Patties": ["Mince", "Patties"],
  Offal: ["Mogodu", "Liver", "Maotwana & Heads"],
  "Biltong & Droewors": ["Biltong", "Droewors"],
};

export const BUTCHERY_VENDOR_DEPARTMENT_ACCESS: Record<string, string[]> = {
  "red-meat": ["Beef", "Pork", "Lamb & Mutton", "Mince & Patties"],
  poultry: ["Chicken"],
  "braai-wors": ["Braai Packs", "Boerewors & Sausages", "Biltong & Droewors"],
  offal: ["Offal"],
};

export function canListButcheryDepartment(categorySlugs: string[], departmentName: string) {
  return Object.entries(BUTCHERY_VENDOR_DEPARTMENT_ACCESS).some(([slug, departments]) =>
    categorySlugs.includes(slug) && departments.includes(departmentName));
}

export const BUTCHERY_FILTERS = [
  { key: "weight", label: "Weight", options: ["500 g", "1 kg", "2 kg", "5 kg+"] },
  { key: "state", label: "Fresh or frozen", options: ["Fresh", "Frozen"] },
  { key: "prep", label: "Preparation", options: ["Plain", "Marinated"] },
  { key: "cut", label: "Cut style", options: ["Whole", "Cubed", "Sliced", "Minced"] },
  { key: "dietary", label: "Dietary", options: ["Halaal"] },
] as const;
