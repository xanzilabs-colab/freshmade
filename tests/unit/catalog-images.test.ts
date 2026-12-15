import { describe, expect, it } from "vitest";
import { catalogImageUrl, isExternalImageUrl } from "@/lib/catalog-images";

describe("catalog image URLs", () => {
  it("passes through hosted HTTPS image URLs", () => {
    const storageUrl = (path: string) => `https://storage.example.test/${path}`;
    expect(catalogImageUrl("https://images.example.test/menu.jpg", storageUrl)).toBe("https://images.example.test/menu.jpg");
  });

  it("requests a small WebP rendition from Contentful for menu thumbnails", () => {
    const storageUrl = (path: string) => `https://storage.example.test/${path}`;
    const result = catalogImageUrl("https://images.ctfassets.net/project/menu.jpg", storageUrl);
    expect(result).not.toBeNull();
    const url = new URL(result!);
    expect(url.searchParams.get("w")).toBe("640");
    expect(url.searchParams.get("h")).toBe("480");
    expect(url.searchParams.get("fm")).toBe("webp");
    expect(url.searchParams.get("q")).toBe("75");
  });

  it("continues resolving storage paths and rejects non-HTTPS absolute URLs", () => {
    const storageUrl = (path: string) => `https://storage.example.test/${path}`;
    expect(catalogImageUrl("product-1/photo.webp", storageUrl)).toBe("https://storage.example.test/product-1/photo.webp");
    expect(catalogImageUrl("http://images.example.test/menu.jpg", storageUrl)).toBeNull();
  });

  it("distinguishes external image URLs from storage object paths", () => {
    expect(isExternalImageUrl("https://images.example.test/menu.jpg")).toBe(true);
    expect(isExternalImageUrl("http://images.example.test/menu.jpg")).toBe(true);
    expect(isExternalImageUrl("product-1/photo.webp")).toBe(false);
    expect(isExternalImageUrl(null)).toBe(false);
  });
});
