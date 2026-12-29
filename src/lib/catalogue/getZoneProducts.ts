import { unstable_cache } from "next/cache";
import { supabaseServer } from "@/lib/supabase/server";
import { withTimeout } from "@/lib/net/withTimeout";

export async function getZoneProducts({
  zoneId,
  page = 0,
  pageSize = 24,
}: {
  zoneId: string;
  page?: number;
  pageSize?: number;
}) {
  const supabase = await supabaseServer();
  const from = page * pageSize;
  const to = from + pageSize - 1;

  const { data, error } = await withTimeout(
    supabase
      .from("shop_products_in_zone")
      .select("product_id,name,brand,size_label,image_path,combined_stock,partner_count")
      .eq("zone_id", zoneId)
      .order("name", { ascending: true })
      .range(from, to),
    8000,
    "shop catalogue",
  );

  if (error) throw error;
  return data ?? [];
}

export function getCachedZoneProducts(zoneId: string, page = 0) {
  return unstable_cache(
    () => getZoneProducts({ zoneId, page }),
    ["zone-products", zoneId, String(page)],
    { revalidate: 60, tags: [`zone:${zoneId}`] },
  )();
}
