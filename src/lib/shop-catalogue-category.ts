type ShopCatalogueCategoryProduct = {
  name: string;
  departmentName: string | null;
  categoryName: string | null;
};

const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function matchesShopCatalogueCategory(
  product: ShopCatalogueCategoryProduct,
  selectedCategory: string,
) {
  const label = normalize(selectedCategory);
  const department = normalize(product.departmentName ?? "");
  const category = normalize(product.categoryName ?? "");
  const name = normalize(product.name);
  const isMaizeProduct = /\b(?:maize|maizemeal|mealie|mielie)\b/.test(name);

  if (!label || label === "all items" || label === "all") return true;
  if (/^(food|kotas?|wings|desserts?|frozen treats|chips|shisanyama|plates|burgers?|baked)$/.test(label)) return false;
  if (/^(maize|maize meal|mealie meal|mielie meal)$/.test(label)) return isMaizeProduct || department === "maize" || category === "maize";
  if (/^(bakery|bread|bread rolls wraps bagels)$/.test(label) && isMaizeProduct) return false;
  if (label === "groceries" || label.includes("spaza")) {
    return /bakery|pantry|fresh produce|grocer|household|personal care|snack|maize|meat|dairy|frozen/.test(`${department} ${category}`);
  }
  if (/^(drinks?|beverages?)$/.test(label)) {
    return /beverage|drink|juice|cordial|water|coffee|tea/.test(`${department} ${category}`);
  }
  if (/^(liquor|alcohol|liquor 18+)$/.test(label)) {
    return /liquor|beer|wine|spirit|alcohol|cider/.test(`${department} ${category}`);
  }
  if (label === "liquor beer wine") return department === label || category === label;
  if (label === "hubbly") return /hubbly|shisha|hookah/.test(`${department} ${category}`);
  if (label === "wholesale and bulk" || label === "wholesale" || label === "bulk") {
    return /wholesale|bulk|multipack|multi pack|case of|family pack/.test(`${department} ${category} ${name}`);
  }
  if (/^(garden|gardens and local market|fresh from local markets|fresh produce|plants)$/.test(label)) {
    return /fresh produce|garden|plant/.test(`${department} ${category}`);
  }
  if (/^(live chickens|live poultry|livestock|poultry)$/.test(label)) {
    return /live poultry|chicken|poultry/.test(`${department} ${category}`);
  }
  if (label === "motor care") return department === label;

  if (department === label || category === label) return true;
  if (category && (category.includes(label) || label.includes(category))) return true;
  return name.includes(label);
}
