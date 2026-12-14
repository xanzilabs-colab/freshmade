const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

export type VendorPayoutScheduleEligibilityInput = {
  status: string;
  isDemo: boolean;
  createdAt: string;
  statusChangedAt: string | null;
  proxyApprovedAt: string | null;
};

export type VendorPayoutScheduleEligibility = {
  eligible: boolean;
  eligibleAt: string | null;
  reason: string | null;
};

export function vendorPayoutScheduleEligibility(
  vendor: VendorPayoutScheduleEligibilityInput,
  now = Date.now(),
): VendorPayoutScheduleEligibility {
  if (!vendor.createdAt) {
    return { eligible: false, eligibleAt: null, reason: "We could not verify when your shop began operating." };
  }
  const timestamps = [
    vendor.createdAt,
    vendor.statusChangedAt,
    vendor.proxyApprovedAt,
  ].filter((value): value is string => Boolean(value));
  const times = timestamps.map(Date.parse);
  if (times.some((value) => !Number.isFinite(value))) {
    return { eligible: false, eligibleAt: null, reason: "We could not verify when your shop began operating." };
  }

  const eligibleAt = new Date(Math.max(...times) + THIRTY_DAYS_MS);
  if (vendor.isDemo) {
    return { eligible: false, eligibleAt: eligibleAt.toISOString(), reason: "Demo shops cannot schedule payouts." };
  }
  if (vendor.status !== "active" && vendor.status !== "proxy_approved") {
    return { eligible: false, eligibleAt: eligibleAt.toISOString(), reason: "Your shop must be approved and operating to schedule payouts." };
  }
  if (now <= eligibleAt.getTime()) {
    return { eligible: false, eligibleAt: eligibleAt.toISOString(), reason: "Payout scheduling is available after your shop has operated for more than 30 days." };
  }
  return { eligible: true, eligibleAt: eligibleAt.toISOString(), reason: null };
}
