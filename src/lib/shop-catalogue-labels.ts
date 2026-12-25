const departmentLabels: Record<string, string> = {
  "Drinks & Juices": "Drinks",
  "Vapes & Nicotine (18+)": "Hubbly & Vapes (18+)",
  "Wine, Beer & Spirits (18+)": "Liquor, Beer & Wine (18+)",
};

export function shopCatalogueDepartmentLabel(name: string) {
  return departmentLabels[name] ?? name;
}

const browseDepartmentPriority = new Map([
  ["Drinks & Juices", 0],
  ["Wine, Beer & Spirits (18+)", 1],
  ["Vapes & Nicotine (18+)", 2],
]);

export function prioritizeShopCatalogueDepartments<T extends { name: string; sort_order: number }>(departments: T[]) {
  return [...departments].sort((left, right) => (
    (browseDepartmentPriority.get(left.name) ?? Number.MAX_SAFE_INTEGER)
      - (browseDepartmentPriority.get(right.name) ?? Number.MAX_SAFE_INTEGER)
    || left.sort_order - right.sort_order
    || left.name.localeCompare(right.name)
  ));
}
