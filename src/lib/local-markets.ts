export type LocalMarketBundleType = "single" | "weight" | "count";

export type LocalMarketBundle = {
  market_bundle_type: LocalMarketBundleType;
  market_bundle_value: number | string | null;
  market_bundle_unit: string | null;
};

export function localMarketBundleLabel(bundle: LocalMarketBundle): string {
  if (bundle.market_bundle_type === "single") return "Single item";
  const value = Number(bundle.market_bundle_value);
  const formattedValue = Number.isInteger(value) ? String(value) : String(value);
  return `${formattedValue} ${bundle.market_bundle_unit ?? ""}`.trim();
}

export function localMarketOrderName(categoryName: string, bundle: LocalMarketBundle): string {
  return `${categoryName} · ${localMarketBundleLabel(bundle)}`;
}
