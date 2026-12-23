import { describe, expect, it } from "vitest";
import { normalizeProductPreparation } from "@/lib/product-preparation";

describe("product preparation settings", () => {
  it("uses a configured preparation time instead of marking the item ready now", () => {
    expect(normalizeProductPreparation(true, 20)).toEqual({
      readyNow: false,
      prepMinutes: 20,
    });
  });

  it("preserves the ready-now setting when no item preparation time is configured", () => {
    expect(normalizeProductPreparation(true, null)).toEqual({
      readyNow: true,
      prepMinutes: null,
    });
  });
});
