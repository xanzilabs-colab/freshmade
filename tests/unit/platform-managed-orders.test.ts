import { describe, expect, it } from "vitest";
import { canTransition } from "@/lib/order-transitions";

describe("platform-managed order transitions", () => {
  it("allows admins to accept new orders without granting that action to customers", () => {
    expect(canTransition("awaiting_vendor", "preparing", "admin")).toBe(true);
    expect(canTransition("awaiting_vendor", "ready", "admin")).toBe(true);
    expect(canTransition("awaiting_vendor", "preparing", "customer")).toBe(false);
  });
});
