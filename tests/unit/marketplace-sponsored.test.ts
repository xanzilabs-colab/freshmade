import { describe, expect, it } from "vitest";
import { insertSponsored } from "@/lib/marketplace-sponsored";

describe("insertSponsored", () => {
  it("keeps paid items visible when there are too few or no organic items", () => {
    expect(insertSponsored([{ id: "organic" }], [{ id: "paid-a" }, { id: "paid-b" }], 5, 2)).toEqual([
      { id: "organic", sponsored: false },
      { id: "paid-a", sponsored: true },
      { id: "paid-b", sponsored: true },
    ]);
    expect(insertSponsored([], [{ id: "paid-a" }], 5, 2)).toEqual([{ id: "paid-a", sponsored: true }]);
  });

  it("interleaves paid items and respects the paid-item cap", () => {
    const result = insertSponsored(
      [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }],
      [{ id: "paid-a" }, { id: "paid-b" }],
      2,
      1,
    );
    expect(result).toEqual([
      { id: "a", sponsored: false }, { id: "b", sponsored: false },
      { id: "paid-a", sponsored: true },
      { id: "c", sponsored: false }, { id: "d", sponsored: false },
    ]);
  });
});
