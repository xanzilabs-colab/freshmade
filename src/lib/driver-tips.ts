export const DRIVER_TIP_PRESET_RAND = [0, 5, 10, 15, 20] as const;
export const DEFAULT_DRIVER_TIP_RAND = 10;
export const MAX_DRIVER_TIP_RAND = 21_474_836;

export type DriverTipSelection = { amountCents: number; custom: boolean };

export function wholeRandTipCents(amountRand: number) {
  if (!Number.isSafeInteger(amountRand) || amountRand < 0 || amountRand > MAX_DRIVER_TIP_RAND) {
    throw new RangeError("Enter a whole Rand tip amount within the supported payment limit.");
  }
  return amountRand * 100;
}
