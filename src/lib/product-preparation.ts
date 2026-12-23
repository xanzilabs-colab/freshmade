export function normalizeProductPreparation(readyNow: boolean, prepMinutes: number | null) {
  return prepMinutes === null
    ? { readyNow, prepMinutes }
    : { readyNow: false, prepMinutes };
}
