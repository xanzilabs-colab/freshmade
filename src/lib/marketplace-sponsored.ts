export function insertSponsored<T>(organic: readonly T[], sponsored: readonly T[], interval: number, cap: number) {
  const result: (T & { sponsored?: boolean })[] = [];
  let sponsorIndex = 0;
  const sponsorLimit = Math.min(cap, sponsored.length);
  organic.forEach((item, index) => {
    result.push({ ...item, sponsored: false });
    if (interval > 0 && (index + 1) % interval === 0 && sponsorIndex < sponsorLimit) {
      result.push({ ...sponsored[sponsorIndex], sponsored: true });
      sponsorIndex += 1;
    }
  });
  while (sponsorIndex < sponsorLimit) {
    result.push({ ...sponsored[sponsorIndex], sponsored: true });
    sponsorIndex += 1;
  }
  return result;
}
