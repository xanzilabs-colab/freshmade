import { describe, expect, it } from "vitest";
import { formatOrderNumber } from "@/lib/order-number";

describe("formatOrderNumber", () => {
  it("uses the service-prefixed number when present", () => {
    expect(formatOrderNumber({ number: 42, service_number: "FE-000042" })).toBe("FE-000042");
  });

  it("keeps existing numeric order numbers unchanged", () => {
    expect(formatOrderNumber({ number: 42, service_number: null })).toBe("42");
  });
});
