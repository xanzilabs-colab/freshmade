import { normalizeCatalogueImport, parseCatalogueJson } from "@/lib/shop-catalogue-import";

export type PlatformMenuImportRow = {
  name: string;
  description: string;
  menuCategory: string;
  categoryIsMissing: boolean;
  priceCents: number;
  imageUrl: string | null;
};

export function normalizePlatformMenuJson(text: string): PlatformMenuImportRow[] {
  return normalizeCatalogueImport(parseCatalogueJson(text)).map((row, index) => {
    let imageUrl: string | null = null;
    if (row.imagePath) {
      let url: URL;
      try {
        url = new URL(row.imagePath);
      } catch {
        throw new Error(`Product ${index + 1} image must be an HTTPS URL.`);
      }
      if (url.protocol !== "https:") throw new Error(`Product ${index + 1} image must be an HTTPS URL.`);
      imageUrl = url.toString();
    }
    const menuCategory = (row.category ?? "").slice(0, 40);
    return {
      name: row.name.slice(0, 80),
      description: (row.description ?? "").slice(0, 500),
      menuCategory: menuCategory || "Other",
      categoryIsMissing: !menuCategory,
      priceCents: row.priceCents,
      imageUrl,
    };
  });
}
