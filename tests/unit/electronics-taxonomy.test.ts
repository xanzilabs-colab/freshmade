import { describe, expect, it } from "vitest";
import {
  ELECTRONICS_ACCESSORY_GROUPS,
  electronicsProductTitle,
  electronicsTypesForGroup,
  normalizeElectronicsBrand,
} from "@/lib/electronics-taxonomy";

describe("Electronics & Accessories taxonomy", () => {
  it("defines the five browse groups and their product types", () => {
    expect(ELECTRONICS_ACCESSORY_GROUPS).toHaveLength(5);
    expect(electronicsTypesForGroup("charging-power")).toContain("USB-C Cable");
    expect(electronicsTypesForGroup("phone-protection-mounts")).toContain("Car Phone Holder");
    expect(electronicsTypesForGroup("unknown")).toEqual([]);
    expect(electronicsTypesForGroup()).toHaveLength(29);
  });

  it("normalizes brands and creates a readable title", () => {
    expect(normalizeElectronicsBrand("  Acme   Audio ")).toBe("Acme Audio");
    expect(electronicsProductTitle(" Acme  ", " TWS-10 ", "Wireless Earbuds"))
      .toBe("Acme TWS-10 Wireless Earbuds");
  });
});
