import { describe, expect, it } from "vitest";
import { canPayWithWallet, walletAmountToCents } from "@/lib/customer-wallet";

describe("customer wallet helpers", () => {
  it("parses Rand amounts to integer cents without accepting fractions of a cent", () => {
    expect(walletAmountToCents("10")).toBe(1000);
    expect(walletAmountToCents("25.5")).toBe(2550);
    expect(walletAmountToCents("25.05")).toBe(2505);
    expect(walletAmountToCents("25.005")).toBeNull();
    expect(walletAmountToCents("R25")).toBeNull();
  });

  it("allows checkout only when a known wallet balance covers the total", () => {
    expect(canPayWithWallet(2500, 2500)).toBe(true);
    expect(canPayWithWallet(2499, 2500)).toBe(false);
    expect(canPayWithWallet(undefined, 2500)).toBe(false);
    expect(canPayWithWallet(2500, undefined)).toBe(false);
  });
});
