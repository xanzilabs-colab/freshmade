import { describe, expect, it } from "vitest";
import {
  isSupportedBarcode,
  isValidBarcodeProviderResponse,
  normalizeBarcode,
  parseOpenFactsSisterResponse,
  parseOpenFoodFactsResponse,
  parseOpenProductsFactsResponse,
  parseUpcItemDbResponse,
} from "@/lib/barcode-lookup";

describe("barcode lookup helpers", () => {
  it("normalizes and accepts supported UPC and EAN lengths", () => {
    expect(normalizeBarcode("  1234 5678 ")).toBe("12345678");
    expect(normalizeBarcode(" 0049000028904 ")).toBe("0049000028904");
    expect(["12345678", "123456789012", "1234567890123", "12345678901234"].every(isSupportedBarcode)).toBe(true);
    expect(isSupportedBarcode("1234567")).toBe(false);
    expect(isSupportedBarcode("1234567A")).toBe(false);
  });

  it("parses UPCitemdb details and rejects non-HTTPS images", () => {
    expect(parseUpcItemDbResponse({
      items: [{ upc: "12345678", title: " Charger ", brand: "Acme", description: "Fast charger", images: ["http://example.test/a.jpg"] }],
    }, "12345678")).toEqual({
      barcode: "12345678",
      title: "Charger",
      brand: "Acme",
      description: "Fast charger",
      imageUrl: null,
      category: null,
      source: "upcitemdb",
    });
  });

  it("does not map a UPCitemdb result for a different barcode", () => {
    expect(parseUpcItemDbResponse({
      items: [{ upc: "001234567890", title: "Different item" }],
    }, "001234567891")).toBeNull();
  });

  it("matches a UPC-A to the equivalent zero-prefixed EAN while keeping the request string", () => {
    expect(parseUpcItemDbResponse({
      items: [{ ean: "0049000028904", title: "Cola" }],
    }, "049000028904")?.barcode).toBe("049000028904");
  });

  it("parses only successful Open Products Facts product records", () => {
    expect(parseOpenProductsFactsResponse({
      status: 1,
      product: { code: "12345678", product_name: "Earbuds", brands: "Acme", image_front_url: "https://images.example.test/item.jpg" },
    }, "12345678")?.source).toBe("open-products-facts");
    expect(parseOpenProductsFactsResponse({ status: 0, product: { product_name: "Unknown" } }, "12345678")).toBeNull();
    const v3Product = {
      status: "success",
      product: { code: "12345678", product_name: "USB-C cable", product_type: "product" },
    };
    expect(isValidBarcodeProviderResponse("open-products-facts", v3Product, "12345678")).toBe(true);
    expect(parseOpenProductsFactsResponse(v3Product, "12345678")?.title).toBe("USB-C cable");
    expect(isValidBarcodeProviderResponse("open-products-facts", {
      status: "failure",
      result: { id: "product_found_with_a_different_product_type" },
    }, "12345678")).toBe(true);
    expect(parseOpenProductsFactsResponse({
      status: 1,
      product: { code: "87654321", product_name: "Different item" },
    }, "12345678")).toBeNull();
  });

  it("maps matching Open Food Facts v3 products", () => {
    expect(parseOpenFoodFactsResponse({
      status: "success",
      product: {
        code: "6001052001049",
        product_name: "Wholegrain Wheat Biscuits",
        brands: "Bokomo Weet-Bix",
        generic_name: "Breakfast cereal",
        image_front_url: "https://images.openfoodfacts.org/item.jpg",
      },
    }, "6001052001049")).toEqual({
      barcode: "6001052001049",
      title: "Wholegrain Wheat Biscuits",
      brand: "Bokomo Weet-Bix",
      description: "Breakfast cereal",
      imageUrl: "https://images.openfoodfacts.org/item.jpg",
      category: null,
      source: "open-food-facts",
    });
    expect(parseOpenFoodFactsResponse({
      status: "success",
      product: { code: "6001052001048", product_name: "Different product" },
    }, "6001052001049")).toBeNull();
    expect(parseOpenFoodFactsResponse({ status: "failure" }, "6001052001049")).toBeNull();
  });

  it("maps Open Beauty Facts and Open Pet Food Facts sister database products", () => {
    expect(parseOpenFactsSisterResponse({
      status: "success",
      product: {
        code: "3600523755440",
        product_name: "Face Cream",
        brands: "Example Beauty",
        categories: "Skin care",
      },
    }, "3600523755440", "open-beauty-facts")?.source).toBe("open-beauty-facts");
    expect(parseOpenFactsSisterResponse({
      status: "success",
      product: {
        code: "1234567890123",
        product_name: "Dry Dog Food",
        brands: "Example Pet",
        categories: "Pet food",
      },
    }, "1234567890123", "open-pet-food-facts")?.source).toBe("open-pet-food-facts");
  });

  it("recognizes provider-level no-match responses but rejects malformed success payloads", () => {
    expect(isValidBarcodeProviderResponse("upcitemdb", { code: "OK", total: 0, items: [] }, "12345678")).toBe(true);
    expect(isValidBarcodeProviderResponse("upcitemdb", { error: "upstream failure" }, "12345678")).toBe(false);
    expect(isValidBarcodeProviderResponse("open-products-facts", { status: 0 }, "12345678")).toBe(true);
    expect(isValidBarcodeProviderResponse("open-food-facts", {
      status: "failure",
      result: { id: "product_not_found" },
    }, "12345678")).toBe(true);
    expect(isValidBarcodeProviderResponse("open-food-facts", { status: "failure" }, "12345678")).toBe(false);
  });
});
