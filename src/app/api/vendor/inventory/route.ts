import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { canManageManualMenu } from "@/lib/vendor-menu-policy";
import { vendorCategorySlugs } from "@/lib/vendor-menu-access";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Input = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("update_daily_stock"),
    items: z.array(z.object({
      productId: z.string().uuid(),
      stockCount: z.number().int().min(0).max(10000),
    })).min(1).max(5000),
  }),
  z.object({
    action: z.literal("update_item_stock"),
    productId: z.string().uuid(),
    stockCount: z.number().int().min(0).max(10000),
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

async function inventoryStatus(vendor: { id: string; category_id: string | null }) {
  const admin = supabaseAdmin();
  const categorySlugs = await vendorCategorySlugs(admin, vendor.id, vendor.category_id);
  const requiresDailyStock = !canManageManualMenu(categorySlugs);
  const [{ data: details, error: vendorError }, { data: products, error: productsError }, { data: isLivestock, error: categoryError }] = await Promise.all([
    admin.from("vendors").select("last_stock_update_timestamp").eq("id", vendor.id).single(),
    requiresDailyStock
      ? admin.from("products").select("id,name,track_stock,stock_count").eq("vendor_id", vendor.id).is("deleted_at", null).order("sort_order")
      : Promise.resolve({ data: [], error: null }),
    admin.rpc("category_is_livestock", { p_category_id: vendor.category_id }),
  ]);
  if (vendorError) throw vendorError;
  if (productsError) throw productsError;
  if (categoryError) throw categoryError;
  return {
    requiresDailyStock,
    isLivestock: Boolean(isLivestock),
    lastStockUpdateTimestamp: details.last_stock_update_timestamp as string | null,
    stockUpdatedToday: isTodayInSouthAfrica(details.last_stock_update_timestamp),
    products: products ?? [],
  };
}

export async function GET() {
  try {
    const { vendor } = await requireVendor();
    return Response.json(await inventoryStatus(vendor), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const { vendor } = await requireVendor();
    const input = Input.parse(await request.json());
    const currentStatus = await inventoryStatus(vendor);
    if (!currentStatus.requiresDailyStock) throw new HttpError(403, "Daily stock tracking is only required for catalogue shops.");
    const admin = supabaseAdmin();
    const { error } = input.action === "update_daily_stock"
      ? await admin.rpc("update_vendor_stock", {
        p_vendor_id: vendor.id,
        p_items: input.items.map((item) => ({
          product_id: item.productId,
          stock_count: item.stockCount,
        })),
      })
      : await admin.rpc("update_vendor_product_stock", {
        p_vendor_id: vendor.id,
        p_product_id: input.productId,
        p_stock_count: input.stockCount,
      });
    if (error?.message.includes("daily_stock_update_incomplete")) {
      throw new HttpError(409, "Update the stock count for every menu item.");
    }
    if (error?.message.includes("daily_stock_products_required")) {
      throw new HttpError(409, "Add at least one menu item before updating stock.");
    }
    if (error?.message.includes("invalid_daily_stock_count")) {
      throw new HttpError(400, "Enter a stock count between 0 and 10,000.");
    }
    if (error?.message.includes("invalid_daily_stock_product")) {
      throw new HttpError(404, "That menu item was not found. Refresh and try again.");
    }
    if (error) throw error;
    return Response.json(await inventoryStatus(vendor), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}
