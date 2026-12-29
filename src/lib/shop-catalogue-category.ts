type ShopCatalogueCategoryProduct = {
  name: string;
  departmentName: string | null;
  categoryName: string | null;
  subcategoryName?: string | null;
  isButchery?: boolean;
};

const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const liquorTerms = /\b(alcohol|alcoholic|liquor|beer|lager|ale|cider|wine|champagne|spirits?|vodka|whisky|whiskey|gin|rum|brandy|tequila|cocktails?|liqueurs?)\b/;
const nonAlcoholProductTerms = /\b(glass(?:es)?|goblets?|openers?|corkscrews?|racks?|barware|coasters?|mixers?|decanters?)\b/;
const groceryDepartmentTerms = /\b(grocer(?:y|ies)|spaza|pantry|bakery|beverages?|drinks?|coffee|tea|deli|cold cuts|fish|seafood|frozen|fresh produce|dairy|eggs|meat|poultry|snacks?|sweets|health|pharmacy|cleaning|household|pet supplies|baby|mom|prepared meals|desserts?|personal care)\b/;
const nonGroceryDepartmentTerms = /\b(home appliances|beauty|fragrance|outdoors|braai|hardware|electrical|vapes?|nicotine|tech|gadgets|garden|pool|kitchen|homeware|bags?|luggage|car care|party|gifting|sport|leisure|stationery|crafts|toys|wine|beer|spirits|liquor|alcohol|hubbly|shisha|butchery)\b/;
const drinkDepartmentTerms = /\b(beverages?|drinks?|juices?|cordials?|coffee|tea|hot drinks?)\b/;
const liveStockTerms = /\b(live stock|livestock|live poultry|live chickens?|live goats?|live sheep)\b/;

export function isLiveStockClassification(...values: Array<string | null | undefined>) {
  return liveStockTerms.test(normalize(values.filter(Boolean).join(" ")));
}

function isLiquorProduct(product: ShopCatalogueCategoryProduct) {
  const department = normalize(product.departmentName ?? "");
  if (/\b(liquor|alcohol|beer|wine|spirits)\b/.test(department)) return true;
  const productText = normalize(`${product.name} ${product.categoryName ?? ""} ${product.subcategoryName ?? ""}`);
  return !nonAlcoholProductTerms.test(productText) && liquorTerms.test(productText);
}

export function matchesShopCatalogueCategory(
  product: ShopCatalogueCategoryProduct,
  selectedCategory: string,
) {
  const label = normalize(selectedCategory);
  const department = normalize(product.departmentName ?? "");
  const category = normalize(product.categoryName ?? "");
  const subcategory = normalize(product.subcategoryName ?? "");
  const name = normalize(product.name);
  const assignedText = `${department} ${category} ${subcategory}`;
  const isMaizeProduct = /\b(?:maize|maizemeal|mealie|mielie)\b/.test(name);

  if (!label || label === "all items" || label === "all") return true;
  if (label === "butchery") return product.isButchery === true || department === "butchery";
  if (/^(food|kotas?|wings|desserts?|frozen treats|chips|shisanyama|plates|burgers?|baked)$/.test(label)) return false;
  if (/^(maize|maize meal|mealie meal|mielie meal)$/.test(label)) return isMaizeProduct || department === "maize" || category === "maize";
  if (/^(bakery|bread|bread rolls wraps bagels)$/.test(label) && isMaizeProduct) return false;
  if (label === "groceries" || label.includes("spaza")) {
    return !isLiquorProduct(product)
      && groceryDepartmentTerms.test(assignedText)
      && !nonGroceryDepartmentTerms.test(assignedText);
  }
  if (/^(drinks?|beverages?)$/.test(label)) {
    return !isLiquorProduct(product) && drinkDepartmentTerms.test(assignedText);
  }
  if (/^(liquor|alcohol|liquor 18+)$/.test(label)) return isLiquorProduct(product);
  if (label === "liquor beer wine") return department === label || category === label;
  if (label === "hubbly") return /hubbly|shisha|hookah|vapes?|nicotine/.test(assignedText);
  if (label === "wholesale and bulk" || label === "wholesale" || label === "bulk") {
    return /wholesale|bulk|multipack|multi pack|case of|family pack/.test(`${assignedText} ${name}`);
  }
  if (/^(garden|gardens and local market|fresh from local markets|fresh produce|plants)$/.test(label)) {
    return /fresh produce|garden|plant/.test(assignedText);
  }
  if (/^(live stock|live chickens?|live poultry|livestock|poultry)$/.test(label)) {
    return isLiveStockClassification(product.departmentName, product.categoryName, product.subcategoryName);
  }
  if (label === "motor care") return department === label;

  return department === label
    || category === label
    || subcategory === label
    || Boolean(category && (category.includes(label) || label.includes(category)))
    || Boolean(subcategory && (subcategory.includes(label) || label.includes(subcategory)));
}
