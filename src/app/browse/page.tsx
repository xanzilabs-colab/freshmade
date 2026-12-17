import type { Metadata } from "next";
import { MarketBrowse } from "@/components/customer/market-browse";
import { ShopCataloguePage } from "@/components/customer/shop-catalogue-page";

export const metadata: Metadata = {
  title: "Shop | Fetcha",
  description: "Browse groceries, drinks, and everyday essentials from local shops.",
};

export default async function BrowsePage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; service?: string }>;
}) {
  const { category, service } = await searchParams;
  if (category || service) return <MarketBrowse initialCategory={category} initialService={service} />;
  return <ShopCataloguePage />;
}
