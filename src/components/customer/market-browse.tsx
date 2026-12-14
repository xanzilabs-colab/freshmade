"use client";

import { MarketHome } from "./market-home";

export function MarketBrowse({
  initialCategory,
  initialService,
}: {
  initialCategory?: string;
  initialService?: string;
}) {
  return <MarketHome browseMode initialCategory={initialCategory} initialService={initialService} />;
}
