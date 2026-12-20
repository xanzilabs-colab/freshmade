import { describe, expect, it } from "vitest";
import { insertSponsored } from "@/lib/marketplace-sponsored";

describe("insertSponsored", () => {
  it("keeps paid items visible when there are too few or no organic items", () => {
    expect(insertSponsored([{ id: "organic" }], [{ id: "paid-a" }, { id: "paid-b" }])).toEqual([
      { id: "paid-a", sponsored: true },
      { id: "paid-b", sponsored: true },
      { id: "organic", sponsored: false },
    ]);
    expect(insertSponsored([], [{ id: "paid-a" }])).toEqual([{ id: "paid-a", sponsored: true }]);
  });

  it("puts all sponsored items first while preserving order within each group", () => {
    const result = insertSponsored(
      [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }],
      [{ id: "paid-a" }, { id: "paid-b" }],
    );
    expect(result).toEqual([
      { id: "paid-a", sponsored: true }, { id: "paid-b", sponsored: true },
      { id: "a", sponsored: false }, { id: "b", sponsored: false },
      { id: "c", sponsored: false }, { id: "d", sponsored: false },
    ]);
  });
});
