import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { catalogImageUrl } from "@/lib/catalog-images";
import { dispatchShopListNotifications } from "@/lib/notify";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { requireDriverOnboardingComplete } from "@/lib/driver-onboarding";

const Claim = z.object({ runId: z.string().uuid() });

const selectRun = "id,list_id,driver_id,mode,status,partner_id,bag_count,claimed_at,claim_expires_at,started_at,completed_at,driver_arrived_at,shop_run_carts(id,status,shop_run_cart_lines(id,list_item_id,catalogue_product_id,qty,unit_price_cents,barcode)),shop_run_receipts(id,file_name,shop_name,total_cents,uploaded_at),shop_lists!inner(id,owner_id,name,kind,budget_cents,status,payment_status,payment_option,delivery_address_text,delivery_lat,delivery_lng,subtotal_cents,holding_cents,total_cents,shop_list_groups(id,name,sort_order,is_priority),shop_list_items(id,group_id,name,quantity,note,is_priority,sort_order,status,found_qty,found_price_cents,alternative_status,alternative_text,alternative_price_cents,skipped_at,catalogue_product_id,image_path,shop_catalogue_products(name,brand,size_label,price_cents,image_path)))";
type RunList = {
  id: string;
  owner_id: string;
  name: string;
  kind: string;
  budget_cents: number | null;
  status: string;
  payment_status: string;
  payment_option: string | null;
  delivery_address_text: string | null;
  delivery_lat: number | null;
  delivery_lng: number | null;
  shop_list_groups: { id: string; name: string; sort_order: number; is_priority: boolean }[];
  shop_list_items: {
    id: string;
    quantity: number;
    catalogue_product_id: string | null;
    image_path: string | null;
    shop_catalogue_products: { price_cents: number; image_path: string | null }[] | { price_cents: number; image_path: string | null } | null;
    [key: string]: unknown;
  }[];
};
type RunRow = {
  id: string;
  shop_lists: RunList | RunList[] | null;
  [key: string]: unknown;
};

export async function GET() {
  try {
    const user = await requireRole("driver");
    await requireDriverOnboardingComplete(user.id);
    const admin = supabaseAdmin();
    const [{ data: board, error: boardError }, { data: active, error: activeError }, { data: partners, error: partnersError }] = await Promise.all([
      admin.from("shop_runs").select(selectRun).eq("status", "open").order("created_at").limit(50),
      admin.from("shop_runs").select(selectRun).eq("driver_id", user.id)
        .in("status", ["claimed", "shopping", "packed", "out_for_delivery", "delivered"])
        .order("claimed_at", { ascending: false }),
      admin.from("shop_run_partners").select("id,display_name").eq("is_enabled", true).not("agreement_signed_at", "is", null),
    ]);
    if (boardError) throw boardError;
    if (activeError) throw activeError;
    if (partnersError) throw partnersError;
    const boardRows = (board ?? []) as unknown as RunRow[];
    const activeRows = (active ?? []) as unknown as RunRow[];
    const runs = [...boardRows, ...activeRows];
    const itemIds = [...new Set(runs.flatMap((run) => (Array.isArray(run.shop_lists) ? run.shop_lists[0]?.shop_list_items : run.shop_lists?.shop_list_items) ?? [])
      .map((item) => item.catalogue_product_id).filter((id): id is string => Boolean(id)))];
    const { data: partnerProducts, error: partnerProductsError } = itemIds.length
      ? await admin.from("shop_catalogue_partner_products")
        .select("partner_id,catalogue_product_id,price_cents").in("catalogue_product_id", itemIds).eq("is_available", true)
      : { data: [], error: null };
    if (partnerProductsError) throw partnerProductsError;
    const getList = (run: RunRow) => Array.isArray(run.shop_lists) ? run.shop_lists[0] : run.shop_lists;
    const activeOwnerIds = [...new Set(activeRows
      .map((run) => getList(run)?.owner_id)
      .filter((id): id is string => Boolean(id)))];
    const { data: customers, error: customersError } = activeOwnerIds.length
      ? await admin.from("profiles").select("id,full_name,phone_e164").in("id", activeOwnerIds)
      : { data: [], error: null };
    if (customersError) throw customersError;
    const customerById = new Map((customers ?? []).map((customer) => [customer.id, customer]));
    const addRoutes = (run: RunRow) => {
      const list = getList(run);
      const items = list?.shop_list_items ?? [];
      const suggestions = (partners ?? []).map((partner) => {
        const stocked = items.flatMap((item) => {
          if (!item.catalogue_product_id) return [];
          const partnerProduct = (partnerProducts ?? []).find((row) =>
            row.partner_id === partner.id && row.catalogue_product_id === item.catalogue_product_id);
          return partnerProduct ? [{ quantity: item.quantity, price: partnerProduct.price_cents }] : [];
        });
        return {
          id: partner.id,
          name: partner.display_name,
          coveredCount: stocked.length,
          estimatedTotal: stocked.reduce((sum, item) => sum + item.quantity * item.price, 0),
        };
      }).filter((partner) => partner.coveredCount > 0)
        .sort((a, b) => b.coveredCount - a.coveredCount || a.estimatedTotal - b.estimatedTotal);
      const customer = run.driver_id === user.id && list ? customerById.get(list.owner_id) : null;
      return {
        ...run,
        shop_list: list ? {
          ...list,
          contact_name: customer?.full_name ?? null,
          contact_phone_e164: customer?.phone_e164 ?? null,
          shop_list_items: list.shop_list_items.map((item) => {
            const product = Array.isArray(item.shop_catalogue_products)
              ? item.shop_catalogue_products[0] ?? null
              : item.shop_catalogue_products;
            const imagePath = item.image_path ?? product?.image_path ?? null;
            return {
              ...item,
              image_url: catalogImageUrl(imagePath, (path) => admin.storage.from("shop-catalogue-images").getPublicUrl(path).data.publicUrl),
              shop_catalogue_products: product,
            };
          }),
        } : null,
        suggestedPartners: suggestions,
      };
    };
    return Response.json({
      board: boardRows.map(addRoutes),
      active: activeRows.map(addRoutes),
    }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    return toResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireRole("driver");
    await requireDriverOnboardingComplete(user.id);
    const { runId } = Claim.parse(await request.json());
    const { data, error } = await supabaseAdmin().rpc("claim_shop_run", {
      p_run_id: runId,
      p_driver_id: user.id,
    });
    if (error) {
      if (error.message === "shop_run_unavailable") throw new HttpError(409, "Already claimed. Refresh the Shop Runs tab.");
      if (error.message === "shop_list_not_claimable") throw new HttpError(409, "This Shop Run is no longer available to claim.");
      if (error.message === "shop_run_driver_required") throw new HttpError(403, "An approved shopper account is required.");
      throw error;
    }
    if (data?.list_id) {
      await dispatchShopListNotifications(data.list_id);
    }
    return Response.json({ run: data });
  } catch (error) {
    return toResponse(error);
  }
}
