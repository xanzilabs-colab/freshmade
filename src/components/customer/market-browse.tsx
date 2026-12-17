"use client";

import { MarketHome } from "./market-home";

export function MarketBrowse({
  initialCategory,
  initialService,
  catalogueMode = false,
}: {
  initialCategory?: string;
  initialService?: string;
  catalogueMode?: boolean;
}) {
  return <MarketHome browseMode initialCategory={initialCategory} initialService={initialService} catalogueMode={catalogueMode} />;
}
