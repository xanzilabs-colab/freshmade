import { describe, expect, it } from "vitest";
import { canTransition } from "@/lib/order-transitions";

describe("platform-managed order transitions", () => {
  it("allows both admins and vendors to manage platform-managed orders", () => {
    expect(canTransition("awaiting_vendor", "preparing", "admin")).toBe(true);
    expect(canTransition("awaiting_vendor", "ready", "admin")).toBe(true);
    expect(canTransition("awaiting_vendor", "preparing", "vendor")).toBe(true);
    expect(canTransition("awaiting_vendor", "ready", "vendor")).toBe(true);
    expect(canTransition("preparing", "ready", "admin")).toBe(true);
    expect(canTransition("preparing", "ready", "vendor")).toBe(true);
    expect(canTransition("ready", "collected", "admin")).toBe(true);
    expect(canTransition("ready", "collected", "vendor")).toBe(true);
    expect(canTransition("awaiting_vendor", "preparing", "customer")).toBe(false);
  });
});
