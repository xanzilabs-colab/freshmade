export function isSingleVendorEatsOrderAllowed(vendors: readonly { department: string }[]) {
  return vendors.length <= 1 || vendors.every((vendor) => vendor.department === "shop");
}
