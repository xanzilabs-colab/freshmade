import { afterEach, describe, expect, it } from "vitest";
import {
  clearCustomerOrderSnapshots,
  getCustomerOrderSnapshot,
  setCustomerOrderSnapshot,
} from "@/lib/customer-order-cache";

afterEach(clearCustomerOrderSnapshots);

describe("customer order snapshots", () => {
  it("keeps snapshots isolated by customer and clears them on session changes", () => {
    const first = { orders: [], accountRequired: false };
    const second = { orders: [], accountRequired: true };

    setCustomerOrderSnapshot("customer-a", first);
    setCustomerOrderSnapshot("customer-b", second);

    expect(getCustomerOrderSnapshot("customer-a")).toEqual(first);
    expect(getCustomerOrderSnapshot("customer-b")).toEqual(second);

    clearCustomerOrderSnapshots();

    expect(getCustomerOrderSnapshot("customer-a")).toBeNull();
    expect(getCustomerOrderSnapshot("customer-b")).toBeNull();
  });
});
