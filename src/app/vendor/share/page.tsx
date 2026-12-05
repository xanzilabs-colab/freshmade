import { requireVendor } from "@/lib/auth";
import { VendorShare } from "@/components/vendor/vendor-share";

export const dynamic = "force-dynamic";

export default async function VendorSharePage() {
  const { vendor } = await requireVendor();
  return <VendorShare slug={vendor.slug} businessName={vendor.business_name} />;
}
