export function insertSponsored<Organic, Paid>(organic: readonly Organic[], sponsored: readonly Paid[]) {
  return [
    ...sponsored.map((item) => ({ ...item, sponsored: true as const })),
    ...organic.map((item) => ({ ...item, sponsored: false as const })),
  ];
}
