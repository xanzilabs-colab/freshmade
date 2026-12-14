import type { Metadata } from "next";
import { MarketBrowse } from "@/components/customer/market-browse";

export const metadata: Metadata = {
  title: "Browse local shops | FreshMade",
  description: "Browse local food, spaza shops, drinks and more around Lebowakgomo.",
};

export default async function BrowsePage({ searchParams }: { searchParams: Promise<{ category?: string; service?: string }> }) {
  const { category, service } = await searchParams;
  return <MarketBrowse initialCategory={category} initialService={service} />;
}
