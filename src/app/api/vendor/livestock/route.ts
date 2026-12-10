import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Input = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("update_stock"),
    items: z.array(z.object({
      productId: z.string().uuid(),
      stockCount: z.number().int().min(0).max(10000),
    })).min(1).max(100),
  }),
  z.object({
    action: z.literal("set_order_cap"),
    maxLivestockPerOrder: z.number().int().min(1).max(10000).nullable(),
  }),
]);

function isTodayInSouthAfrica(value: string | null) {
  if (!value) return false;
  const date = (timestamp: string) => new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Johannesburg",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(timestamp));
  return date(value) === date(new Date().toISOString());
}

async function livestockStatus(vendor: { id: string; category_id: string | null }) {
  const admin = supabaseAdmin();
  const { data: isLivestock, error: categoryError } = await admin.rpc("category_is_livestock", {
    p_category_id: vendor.category_id,
  });
  if (categoryError) throw categoryError;
  if (!isLivestock) return { isLivestock: false as const };

  const [{ data: details, error: vendorError }, { data: products, error: productsError }] = await Promise.all([
    admin.from("vendors").select("max_livestock_per_order,last_stock_update_timestamp").eq("id", vendor.id).single(),
    admin.from("products").select("id,name,track_stock,stock_count").eq("vendor_id", vendor.id).is("deleted_at", null).order("sort_order"),
  ]);
  if (vendorError) throw vendorError;
  if (productsError) throw productsError;
  return {
    isLivestock: true as const,
    maxLivestockPerOrder: details.max_livestock_per_order as number | null,
    lastStockUpdateTimestamp: details.last_stock_update_timestamp as string | null,
    stockUpdatedToday: isTodayInSouthAfrica(details.last_stock_update_timestamp),
    products: products ?? [],
  };
}

export async function GET() {
  try {
    const { vendor } = await requireVendor();
    return Response.json(await livestockStatus(vendor), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const { vendor } = await requireVendor();
    const input = Input.parse(await request.json());
    const currentStatus = await livestockStatus(vendor);
    if (!currentStatus.isLivestock) throw new HttpError(403, "This control is only available to Live Stock shops.");
    const admin = supabaseAdmin();

    if (input.action === "update_stock") {
      const { error } = await admin.rpc("update_livestock_stock", {
        p_vendor_id: vendor.id,
        p_items: input.items.map((item) => ({
          product_id: item.productId,
          stock_count: item.stockCount,
        })),
      });
      if (error?.message.includes("livestock_stock_update_incomplete")) {
        throw new HttpError(409, "Update the stock count for every live chicken menu item.");
      }
      if (error?.message.includes("livestock_products_required")) {
        throw new HttpError(409, "Add at least one live chicken menu item before updating stock.");
      }
      if (error) throw error;
    } else {
      const { error } = await admin.from("vendors").update({
        max_livestock_per_order: input.maxLivestockPerOrder,
      }).eq("id", vendor.id);
      if (error) throw error;
    }

    return Response.json(await livestockStatus(vendor), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}
