import { requireVendor } from "@/lib/auth";
import { FreshMarketListings } from "@/components/vendor/fresh-market-listings";

export const dynamic = "force-dynamic";

export default async function FreshMarketPage() {
  await requireVendor();
  return <FreshMarketListings />;
}
