type PostgrestError = {
  code?: string;
  message?: string;
  details?: string;
};

function errorText(error: unknown) {
  if (!error || typeof error !== "object") return "";
  const value = error as PostgrestError;
  return `${value.message ?? ""} ${value.details ?? ""}`.toLowerCase();
}

export function isMissingShopCatalogueSubcategoriesTable(error: unknown) {
  const value = error as PostgrestError | null;
  return value?.code === "PGRST205" && errorText(error).includes("shop_catalogue_subcategories");
}

export function isMissingShopCatalogueProductSubcategoryColumn(error: unknown) {
  const value = error as PostgrestError | null;
  const text = errorText(error);
  return (value?.code === "42703" || value?.code === "PGRST204")
    && text.includes("subcategory_id")
    && text.includes("shop_catalogue_products");
}

export function isMissingShopCatalogueProductAttributesColumn(error: unknown) {
  const value = error as PostgrestError | null;
  const text = errorText(error);
  return (value?.code === "42703" || value?.code === "PGRST204")
    && text.includes("attributes")
    && text.includes("shop_catalogue_products");
}

export function isMissingVendorMenuProductSubcategoryColumn(error: unknown) {
  const value = error as PostgrestError | null;
  const text = errorText(error);
  return (value?.code === "42703" || value?.code === "PGRST204")
    && text.includes("subcategory_id")
    && text.includes("products")
    && !text.includes("shop_catalogue_products");
}

export function isMissingVendorMenuProductClassificationColumn(error: unknown) {
  const value = error as PostgrestError | null;
  const text = errorText(error);
  return (value?.code === "42703" || value?.code === "PGRST204")
    && ["department_id", "category_id", "attributes"].some((column) => text.includes(column))
    && text.includes("products")
    && !text.includes("shop_catalogue_products");
}
