import { describe, expect, it } from "vitest";
import { normalizeRelation } from "../../src/lib/normalize-relation";

describe("normalizeRelation", () => {
  it("normalizes singular and plural Supabase relation results", () => {
    const row = { id: "run-1" };

    expect(normalizeRelation(row)).toEqual([row]);
    expect(normalizeRelation([row])).toEqual([row]);
    expect(normalizeRelation(null)).toEqual([]);
    expect(normalizeRelation(undefined)).toEqual([]);
  });
});
