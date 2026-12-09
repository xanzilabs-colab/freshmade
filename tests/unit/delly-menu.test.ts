import { describe, expect, it } from "vitest";
import { parseDellyMenu } from "@/lib/delly-menu";

describe("Delly Eats menu import", () => {
  it("extracts nested categories, prices in cents, descriptions, and HTTPS images", () => {
    expect(parseDellyMenu({
      categories: [{
        name: "Menu",
        categories: [{
          name: "Wings",
          products: [{
            id: "wing-1",
            name: "Zinger Wings",
            shortDescription: [{ lang: "en-ZA", value: "Five spicy wings." }],
            imageName: "https://images.example.test/wings.jpg",
            items: [{ availability: [{ price: 7990 }] }],
          }],
          categories: [],
        }],
        products: [],
      }],
    })).toEqual([{
      sourceId: "wing-1",
      name: "Zinger Wings",
      description: "Five spicy wings.",
      menuCategory: "Wings",
      priceCents: 7990,
      imageUrl: "https://images.example.test/wings.jpg",
      isAvailable: true,
      sortOrder: 0,
    }]);
  });

  it("fails rather than seeding a product with missing or zero pricing", () => {
    expect(() => parseDellyMenu({
      categories: [{ name: "Burgers", products: [{ id: "burger-1", name: "Burger", items: [{ availability: [{ price: 0 }] }] }] }],
    })).toThrow("missing a valid price or item ID");
  });

  it("omits source products marked hidden", () => {
    expect(parseDellyMenu({
      categories: [{
        name: "Add-ons",
        products: [
          { id: "hidden-1", name: "Hidden item", isHidden: true, items: [{ availability: [{ price: 100 }] }] },
          { id: "visible-1", name: "Visible item", items: [{ availability: [{ price: 200 }] }] },
        ],
      }],
    })).toMatchObject([{ sourceId: "visible-1", name: "Visible item", priceCents: 200 }]);
  });

  it("uses Fried Chicken for the source Streetwise section", () => {
    expect(parseDellyMenu({
      categories: [{
        name: "Streetwise",
        products: [{ id: "chicken-1", name: "Chicken meal", items: [{ availability: [{ price: 2500 }] }] }],
      }],
    })[0].menuCategory).toBe("Fried Chicken");
  });
});
