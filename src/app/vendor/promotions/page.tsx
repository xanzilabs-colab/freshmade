import Link from "next/link";
import { AdCampaignBuilder } from "@/components/vendor/ad-campaign-builder";
import { PromotionsManager } from "@/components/vendor/promotions-manager";

export default function PromotionsPage() {
  return <main className="vendor-page mx-auto max-w-5xl px-4 py-6 pb-32">
    <Link href="/vendor" className="text-sm font-bold text-[var(--primary-700)]">{"<"} Vendor home</Link>
    <p className="vendor-page-kicker">Grow your shop</p>
    <h1 className="my-2 text-3xl font-black">Promotions &amp; Ads</h1>
    <p className="vendor-page-intro">Create discount promotions and paid in-app campaigns with live mobile previews.</p>
    <AdCampaignBuilder />
    <div className="mt-10"><PromotionsManager /></div>
  </main>;
}
