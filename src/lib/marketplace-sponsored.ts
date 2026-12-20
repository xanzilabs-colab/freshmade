export function insertSponsored<T>(organic: readonly T[], sponsored: readonly T[]) {
  return [
    ...sponsored.map((item) => ({ ...item, sponsored: true })),
    ...organic.map((item) => ({ ...item, sponsored: false })),
  ];
}
