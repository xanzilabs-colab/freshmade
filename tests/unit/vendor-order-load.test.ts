import { describe, expect, it } from "vitest";
import { vendorOrderLoad } from "@/lib/vendor-order-load";

describe("vendorOrderLoad", () => {
  it("reports the busy threshold separately from the hard cap", () => {
    expect(vendorOrderLoad(5, 5, 10)).toEqual({ highVolume: true, capacityReached: false });
    expect(vendorOrderLoad(10, 5, 10)).toEqual({ highVolume: true, capacityReached: true });
  });

  it("leaves the hard cap unlimited when it is not configured", () => {
    expect(vendorOrderLoad(20, 5, null)).toEqual({ highVolume: true, capacityReached: false });
  });
});
