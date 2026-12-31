import { describe, expect, it } from "vitest";
import { onlyPayShapEnabled } from "@/lib/env";
import { paymentOptionRoute } from "@/lib/payments/options";

describe("PayShap-only payment mode", () => {
  it("reads only the explicit true flag as enabled", () => {
    expect(onlyPayShapEnabled("true")).toBe(true);
    expect(onlyPayShapEnabled("TRUE")).toBe(true);
    expect(onlyPayShapEnabled("false")).toBe(false);
    expect(onlyPayShapEnabled(undefined)).toBe(false);
  });

  it("routes PayShap separately and rejects it as neither cash nor online", () => {
    expect(paymentOptionRoute("payshap")).toEqual({
      manual: false,
      online: false,
      wallet: false,
      payShap: true,
      paymentMethod: "eft",
    });
  });
});
