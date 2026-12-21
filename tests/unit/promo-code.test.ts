import { describe, expect, it } from "vitest";
import { generatePromoCode, normalizePromoCode } from "@/lib/promo-code";

describe("promo code rules", () => {
  it("auto-generates six allowed characters", () => {
    for (let index = 0; index < 100; index++) {
      const code = generatePromoCode();
      expect(code).toMatch(/^[A-Z2-9]{6}$/);
      expect(code).not.toMatch(/[01ILO]/);
    }
  });

  it("accepts valid custom codes and converts them to uppercase", () => {
    expect(normalizePromoCode(" welcome ")).toBe("WELCOME");
    expect(normalizePromoCode("first10")).toBe("FIRST10");
  });

  it("rejects short, long, and symbol codes", () => {
    expect(() => normalizePromoCode("ABC")).toThrow("Codes use 4 to 8 letters or numbers, no spaces or symbols.");
    expect(() => normalizePromoCode("TOOLONG99")).toThrow("Codes use 4 to 8 letters or numbers, no spaces or symbols.");
    expect(() => normalizePromoCode("SAVE-15")).toThrow("Codes use 4 to 8 letters or numbers, no spaces or symbols.");
  });
});
