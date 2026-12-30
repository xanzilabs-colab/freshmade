export type VendorSubscriptionState = "active" | "expired" | "paused" | "trial";

export function vendorSubscriptionState(
  plan: string | null | undefined,
  endsAt: string | null | undefined,
  isStoreActive: boolean,
  now = Date.now(),
): VendorSubscriptionState {
  const endTime = endsAt ? Date.parse(endsAt) : Number.NaN;
  if (Number.isFinite(endTime) && endTime <= now) return "expired";
  if (plan === "trial") return "trial";
  return isStoreActive ? "active" : "paused";
}
