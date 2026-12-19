export const SHOP_LOGO_PLACEHOLDER = "/assets/stock-icon.jpg";
export const SHOP_COVER_PLACEHOLDERS = [
  "/assets/stock-cover.jpeg",
  "/assets/stock-cover-2.jpeg",
] as const;

export function shopCoverPlaceholder(seed: string): string {
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) {
    hash = (Math.imul(hash, 31) + seed.charCodeAt(index)) >>> 0;
  }
  return SHOP_COVER_PLACEHOLDERS[hash % SHOP_COVER_PLACEHOLDERS.length];
}
