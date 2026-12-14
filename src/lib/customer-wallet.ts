export function walletAmountToCents(value: string) {
  const match = /^(\d{1,6})(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!match) return null;
  return Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
}

export function canPayWithWallet(balanceCents: number | null | undefined, totalCents: number | null | undefined) {
  return typeof balanceCents === "number"
    && Number.isSafeInteger(balanceCents)
    && typeof totalCents === "number"
    && Number.isSafeInteger(totalCents)
    && balanceCents >= totalCents;
}
