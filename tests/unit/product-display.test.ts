import { describe, expect, it } from "vitest";
import { displayProductName } from "../../src/lib/product-display";

describe("displayProductName", () => {
  it("removes generated identifier prefixes before the item name", () => {
    expect(displayProductName("item -n-2-en -ssl-x-esl Soulfire")).toBe("Soulfire");
    expect(displayProductName("Item Item -n-2-en -ssl-x-esl Soulfire")).toBe("Soulfire");
  });

  it("leaves regular names unchanged and avoids returning an empty name", () => {
    expect(displayProductName("  Fresh Soulfire  ")).toBe("Fresh Soulfire");
    expect(displayProductName("Item -n-2-en -ssl-x-esl")).toBe("Item -n-2-en -ssl-x-esl");
  });
});
