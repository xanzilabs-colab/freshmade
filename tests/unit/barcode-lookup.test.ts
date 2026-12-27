import { describe, expect, it } from "vitest";
import {
  isSupportedBarcode,
  normalizeBarcode,
  parseOpenProductsFactsResponse,
  parseUpcItemDbResponse,
} from "@/lib/barcode-lookup";

describe("barcode lookup helpers", () => {
  it("normalizes and accepts supported UPC and EAN lengths", () => {
    expect(normalizeBarcode("  1234 5678 ")).toBe("12345678");
    expect(["12345678", "123456789012", "1234567890123", "12345678901234"].every(isSupportedBarcode)).toBe(true);
    expect(isSupportedBarcode("1234567")).toBe(false);
    expect(isSupportedBarcode("1234567A")).toBe(false);
  });

  it("parses UPCitemdb details and rejects non-HTTPS images", () => {
    expect(parseUpcItemDbResponse({
      items: [{ title: " Charger ", brand: "Acme", description: "Fast charger", images: ["http://example.test/a.jpg"] }],
    }, "12345678")).toEqual({
      barcode: "12345678",
      title: "Charger",
      brand: "Acme",
      description: "Fast charger",
      imageUrl: null,
      source: "upcitemdb",
    });
  });

  it("parses only successful Open Products Facts product records", () => {
    expect(parseOpenProductsFactsResponse({
      status: 1,
      product: { product_name: "Earbuds", brands: "Acme", image_front_url: "https://images.example.test/item.jpg" },
    }, "12345678")?.source).toBe("open-products-facts");
    expect(parseOpenProductsFactsResponse({ status: 0, product: { product_name: "Unknown" } }, "12345678")).toBeNull();
  });
});
