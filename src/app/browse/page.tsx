import type { Metadata } from "next";
import { MarketBrowse } from "@/components/customer/market-browse";

export const metadata: Metadata = {
  title: "Shop local | Fetcha",
  description: "Shop local food, groceries, drinks and more around Lebowakgomo.",
};

export default async function BrowsePage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; service?: string }>;
}) {
  const { category, service } = await searchParams;
  const freshMarket = category === "local-markets" || service === "local-markets";
  return <MarketBrowse
    initialCategory={freshMarket ? undefined : category}
    initialService={freshMarket ? undefined : service}
    catalogueMode={(!category && !service) || freshMarket}
  />;
}
