import { requireRole } from "@/lib/auth";
import { AdminShopCatalogue } from "@/components/admin/admin-shop-catalogue";

export default async function AdminShopCataloguePage() {
  await requireRole("admin");
  return <AdminShopCatalogue />;
}
