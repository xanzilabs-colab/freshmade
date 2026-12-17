"use client";

import { ShopCataloguePage } from "./shop-catalogue-page";

export function MarketBrowse({
  initialCategory,
  initialService,
}: {
  initialCategory?: string;
  initialService?: string;
}) {
  void initialCategory;
  void initialService;
  return <ShopCataloguePage />;
}
