import type { Metadata } from "next";
import { MarketHome } from "@/components/customer/market-home";

export const metadata: Metadata = {
  title: "Order local food | Freshamade",
  description: "Find local cooks, bakers, and growers around Lebowakgomo.",
};

export default function OrderPage() {
  return <MarketHome />;
}
