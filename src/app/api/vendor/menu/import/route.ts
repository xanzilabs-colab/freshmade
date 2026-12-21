import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { optionGroupsForRpc } from "@/lib/vendor-menu-options";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { canManageManualMenu } from "@/lib/vendor-menu-policy";
import { vendorCategorySlugs } from "@/lib/vendor-menu-access";
import { VendorMenuCreateSchema } from "@/lib/vendor-menu-schema";

const BatchInput = z.object({ items: z.array(z.unknown()).min(1) });
const MAX_ITEMS_PER_IMPORT = 500;
const RPC_BATCH_SIZE = 20;

export async function POST(request: Request) {
  try {
    const { vendor } = await requireVendor();
    const admin = supabaseAdmin();
    const categorySlugs = await vendorCategorySlugs(admin, vendor.id, vendor.category_id);
    if (!canManageManualMenu(categorySlugs)) {
      throw new HttpError(403, "Choose items from the shop catalogue to add products to your menu.");
    }

    const input = BatchInput.parse(await request.json());
    if (input.items.length > MAX_ITEMS_PER_IMPORT) {
      throw new HttpError(400, `Upload no more than ${MAX_ITEMS_PER_IMPORT} menu items at a time.`);
    }

    const parsedItems = input.items.map((item, index) => ({
      index,
      parsed: VendorMenuCreateSchema.safeParse(item),
    }));
    const invalidItems = parsedItems.filter(({ parsed }) => !parsed.success);
    if (invalidItems.length) {
      const details = invalidItems.slice(0, 5).map(({ index, parsed }) => {
        const reason = parsed.success ? "" : parsed.error.issues[0]?.message ?? "Invalid menu item.";
        return `Item ${index + 1}: ${reason}`;
      });
      if (invalidItems.length > details.length) details.push(`And ${invalidItems.length - details.length} more invalid item(s).`);
      throw new HttpError(400, details.join(" "));
    }

    const validItems = parsedItems.flatMap(({ index, parsed }) => parsed.success ? [{ index, item: parsed.data }] : []);
    const results: { index: number; name: string; productId?: string; error?: string }[] = [];
    for (let offset = 0; offset < validItems.length; offset += RPC_BATCH_SIZE) {
      const batch = validItems.slice(offset, offset + RPC_BATCH_SIZE);
      const batchResults = await Promise.all(batch.map(async ({ index, item }) => {
        try {
          const { data: productId, error } = await admin.rpc("save_vendor_menu_item", {
            p_product_id: null,
            p_vendor_id: vendor.id,
            p_product: {
              name: item.name,
              description: item.description,
              menu_category: item.menuCategory,
              subcategory_id: item.subcategoryId,
              price_cents: item.priceCents,
              is_available: item.isAvailable,
              ready_now: item.readyNow,
              prep_minutes: item.prepMinutes,
              available_for_delivery: item.availableForDelivery,
              available_for_collection: item.availableForCollection,
              track_stock: item.trackStock,
              stock_count: item.trackStock ? item.stockCount : null,
              low_stock_threshold: item.trackStock ? item.lowStockThreshold : null,
            },
            p_groups: optionGroupsForRpc(item.optionGroups),
          });
          if (error || !productId) return { index, name: item.name, error: "Could not save this item." };
          return { index, name: item.name, productId };
        } catch {
          return { index, name: item.name, error: "Could not save this item." };
        }
      }));
      results.push(...batchResults);
    }

    const failures = results.filter((result) => result.error);
    const importedCount = results.length - failures.length;
    return Response.json(
      { importedCount, failures },
      { status: failures.length ? (importedCount ? 207 : 500) : 201 },
    );
  } catch (error) {
    return toResponse(error);
  }
}
