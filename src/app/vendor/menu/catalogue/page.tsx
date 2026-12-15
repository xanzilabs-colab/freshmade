import { redirect } from "next/navigation";
import { VendorMenuCatalogue } from "@/components/vendor/vendor-menu-catalogue";
import { requireVendor } from "@/lib/auth";
import { canManageManualMenu } from "@/lib/vendor-menu-policy";
import { vendorCategorySlugs } from "@/lib/vendor-menu-access";
import { supabaseAdmin } from "@/lib/supabase/admin";

export default async function VendorMenuCataloguePage() {
  const { vendor } = await requireVendor();
  const categorySlugs = await vendorCategorySlugs(supabaseAdmin(), vendor.id, vendor.category_id);
  if (canManageManualMenu(categorySlugs)) redirect("/vendor/menu/new");
  return <VendorMenuCatalogue />;
}
