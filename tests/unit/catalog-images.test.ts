import { describe, expect, it } from "vitest";
import { catalogImageUrl } from "@/lib/catalog-images";

describe("catalog image URLs", () => {
  it("passes through hosted HTTPS image URLs", () => {
    const storageUrl = (path: string) => `https://storage.example.test/${path}`;
    expect(catalogImageUrl("https://images.example.test/menu.jpg", storageUrl)).toBe("https://images.example.test/menu.jpg");
  });

  it("continues resolving storage paths and rejects non-HTTPS absolute URLs", () => {
    const storageUrl = (path: string) => `https://storage.example.test/${path}`;
    expect(catalogImageUrl("product-1/photo.webp", storageUrl)).toBe("https://storage.example.test/product-1/photo.webp");
    expect(catalogImageUrl("http://images.example.test/menu.jpg", storageUrl)).toBeNull();
  });
});
