export function vendorOrderLoad(activeOrders: number, volumeLimit: number, maxActiveOrders: number | null) {
  return {
    highVolume: activeOrders >= volumeLimit,
    capacityReached: maxActiveOrders !== null && activeOrders >= maxActiveOrders,
  };
}
