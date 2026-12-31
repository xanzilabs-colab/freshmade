import { isAlcoholicProduct } from "@/lib/marketplace-product-categories";

type BrowseProduct = {
  id: string;
  name: string;
  menu_category: string | null;
  catalogue_department_id: string | null;
  catalogue_department_name: string | null;
  catalogue_category_id: string | null;
  catalogue_category_name: string | null;
  catalogue_subcategory_id: string | null;
  catalogue_subcategory_name: string | null;
  local_market_category_id: string | null;
  local_market_category_name: string | null;
  local_market_parent_category_id: string | null;
  local_market_parent_category_name: string | null;
};

const normalizeText = (value: string | null | undefined) =>
  (value ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const spiritsWords = /\b(spirits?|vodka|whisk(?:e)?y|gin|rum|brandy|tequila|liqueurs?|cognac)\b/;
const hubblyWords = /\b(hubbly|shisha|hookah|vapes?|nicotine|coals?|flavours?|strings?|heat\s*management|bowls?|tongs?|vases?|foils?|starter\s*devices?)\b/;

export function isHubblyBrowseProduct(product: BrowseProduct) {
  return hubblyWords.test(normalizeText([
    product.catalogue_department_name,
    product.catalogue_category_name,
    product.catalogue_subcategory_name,
    product.menu_category,
    product.name,
  ].filter(Boolean).join(" ")));
}

export function productMatchesBrowseDepartment(product: BrowseProduct, department: { id: string; name: string }) {
  const name = normalizeText(department.name);
  if (/\b(liquor|alcohol|wine|beer|spirits)\b/.test(name) && isHubblyBrowseProduct(product)) return false;
  if (product.catalogue_category_id === department.id
    || product.catalogue_department_id === department.id
    || product.catalogue_subcategory_id === department.id) return true;
  if (product.local_market_category_id === department.id || product.local_market_parent_category_id === department.id) return true;
  if (!name) return false;
  const text = ` ${normalizeText(`${product.name} ${product.menu_category ?? ""} ${product.catalogue_category_name ?? ""} ${product.catalogue_subcategory_name ?? ""} ${product.local_market_category_name ?? ""} ${product.local_market_parent_category_name ?? ""}`)} `;
  if (normalizeText(product.catalogue_category_name) === name
    || normalizeText(product.catalogue_subcategory_name) === name
    || normalizeText(product.catalogue_department_name) === name
    || normalizeText(product.menu_category) === name) return true;
  if (/liquor|alcohol/.test(name)) {
    return /liquor|alcohol/.test(normalizeText(product.catalogue_department_name))
      || isAlcoholicProduct(product.menu_category, product.name);
  }
  if (/\bbeers?\b/.test(name)) return /\b(beers?|lagers?|ales?|stouts?|pilsners?)\b/.test(text);
  if (/cider|cooler/.test(name)) return /\b(ciders?|coolers?)\b/.test(text);
  if (/\bwines?\b|champagne|bubbly/.test(name)) {
    return /\b(wines?|champagne|bubbly|merlot|cabernet|sauvignon|chardonnay|pinotage|shiraz)\b/.test(text);
  }
  if (spiritsWords.test(name)) return spiritsWords.test(text);
  return text.includes(` ${name} `);
}
