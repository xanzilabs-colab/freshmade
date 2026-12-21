import { describe, expect, it } from "vitest";
import { fetchAllPages } from "@/lib/supabase/paginate";

describe("fetchAllPages", () => {
  it("retrieves every row across multiple capped database requests", async () => {
    const rows = Array.from({ length: 1_260 }, (_, index) => index);
    const ranges: Array<[number, number]> = [];
    const result = await fetchAllPages<number>(async (from, to) => {
      ranges.push([from, to]);
      return { data: rows.slice(from, to + 1), error: null };
    });

    expect(result).toEqual({ data: rows, error: null });
    expect(ranges).toEqual([[0, 499], [500, 999], [1_000, 1_499]]);
  });

  it("returns an error when a later page fails so callers cannot treat partial data as complete", async () => {
    const failure = { code: "PGRST000" };
    const result = await fetchAllPages<number>(async (from, to) => (
      from === 0
        ? { data: Array.from({ length: to + 1 }, (_, index) => index), error: null }
        : { data: null, error: failure }
    ));

    expect(result.error).toBe(failure);
    expect(result.data).toHaveLength(500);
  });
});
