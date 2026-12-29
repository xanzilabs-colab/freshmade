import { z } from "zod";
import { requireCustomer } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { catalogImageUrl, isExternalImageUrl } from "@/lib/catalog-images";
import { normalizeRelation } from "@/lib/normalize-relation";
import { normalizePhone } from "@/lib/phone";

const UpdateList = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  kind: z.enum(["shopping", "stokvel", "errands"]).optional(),
  budgetCents: z.number().int().min(0).max(100_000_000).nullable().optional(),
  deliveryLat: z.number().min(-90).max(90).nullable().optional(),
  deliveryLng: z.number().min(-180).max(180).nullable().optional(),
  deliveryAddressText: z.string().trim().max(300).nullable().optional(),
  deliveryPhone: z.string().trim().min(7).max(32).nullable().optional(),
});

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireCustomer();
    const { id } = await params;
    const { data, error } = await supabaseAdmin().from("shop_lists")
      .select("id,owner_id,name,kind,budget_cents,status,source,upload_path,delivery_lat,delivery_lng,delivery_address_text,holding_cents,matched_subtotal_cents,subtotal_cents,fee_cents,total_cents,tip_amount,refunded_cents,payment_status,payment_option,paid_at,created_at,updated_at,shop_list_groups(id,name,sort_order,is_priority),shop_list_items(id,group_id,name,quantity,brand_first,brand_second,note,is_priority,sort_order,parse_confidence,catalogue_product_id,match_method,match_confidence,image_path,status,found_qty,found_price_cents,found_brand,shopper_note,alternative_status,alternative_text,alternative_image_path,alternative_price_cents,skipped_at,shop_catalogue_products(id,name,brand,size_label,price_cents,image_path)),shop_runs(id,driver_id,mode,status,partner_id,bag_count,claimed_at,claim_expires_at,started_at,completed_at,driver_arrived_at,shop_run_receipts(id,file_name,shop_name,total_cents,photo_path,uploaded_at),shop_run_events(id,event_type,list_item_id,payload,created_at))")
      .eq("id", id).eq("owner_id", user.id).maybeSingle();
    if (error) throw error;
    if (!data) throw new HttpError(404, "Shop List not found.");
    const admin = supabaseAdmin();
    const [{ data: cashSetting, error: cashSettingError }, { data: wallet, error: walletError }] = await Promise.all([
      admin.from("platform_settings").select("value").eq("key", "shop_list_cash_enabled").maybeSingle(),
      admin.from("customer_wallets").select("balance_cents").eq("customer_id", user.id).maybeSingle(),
    ]);
    if (cashSettingError) throw cashSettingError;
    if (walletError) throw walletError;
    const itemRows = normalizeRelation(data.shop_list_items);
    const shopRuns = normalizeRelation(data.shop_runs);
    const deliveryRuns = shopRuns.filter((run) => run.status === "out_for_delivery");
    const deliveryRunIds = deliveryRuns.map((run) => run.id);
    const driverIds = [...new Set(deliveryRuns.map((run) => run.driver_id).filter((driverId): driverId is string => Boolean(driverId)))];
    const [pinsResult, driversResult, locationResult] = await Promise.all([
      deliveryRunIds.length
        ? admin.from("shop_run_pins").select("run_id,pin").in("run_id", deliveryRunIds)
        : Promise.resolve({ data: [], error: null }),
      driverIds.length
        ? admin.from("profiles").select("id,full_name,phone_e164").in("id", driverIds)
        : Promise.resolve({ data: [], error: null }),
      deliveryRunIds.length
        ? admin.rpc("shop_run_driver_location", { p_list_id: id, p_customer_id: user.id })
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (pinsResult.error) throw pinsResult.error;
    if (driversResult.error) throw driversResult.error;
    if (locationResult.error) throw locationResult.error;
    const pinsByRun = new Map((pinsResult.data ?? []).map((pin) => [pin.run_id, pin.pin]));
    const driversById = new Map((driversResult.data ?? []).map((driver) => [driver.id, driver]));
    const driverLocation = locationResult.data?.[0] ?? null;
    const photoPaths = [
      ...itemRows.flatMap((item) => [item.image_path, item.alternative_image_path].filter((path): path is string => Boolean(path))),
      ...shopRuns.flatMap((run) => normalizeRelation(run.shop_run_receipts).map((receipt) => receipt.photo_path)),
    ].filter((path): path is string => Boolean(path) && !isExternalImageUrl(path));
    const signedUrls = new Map<string, string>();
    for (const path of [...new Set(photoPaths)]) {
      const bucket = path.includes("/alternative/") || path.includes("/receipts/")
        ? "shop-run-photos"
        : "shop-catalogue-images";
      const { data: signed, error: signedError } = await admin.storage.from(bucket).createSignedUrl(path, 300);
      if (signedError) throw signedError;
      if (signed?.signedUrl) signedUrls.set(path, signed.signedUrl);
    }
    return Response.json({
      list: {
        ...data,
        cash_enabled: cashSetting?.value === true || cashSetting?.value === "true",
        wallet_balance_cents: wallet?.balance_cents ?? 0,
        shop_list_items: itemRows.map((item) => {
          const catalogueProduct = Array.isArray(item.shop_catalogue_products)
            ? item.shop_catalogue_products[0] ?? null
            : item.shop_catalogue_products;
          const imagePath = item.image_path ?? catalogueProduct?.image_path ?? null;
          return {
            ...item,
            shop_catalogue_products: catalogueProduct,
            image_url: imagePath
              ? catalogImageUrl(imagePath, (path) => signedUrls.get(path) ?? admin.storage.from("shop-list-uploads").getPublicUrl(path).data.publicUrl)
              : null,
            alternative_image_url: item.alternative_image_path ? signedUrls.get(item.alternative_image_path) ?? null : null,
          };
        }),
        shop_runs: shopRuns.map((run) => ({
          ...run,
          driver_arrived_at: run.driver_arrived_at ?? null,
          delivery_pin: run.status === "out_for_delivery" ? pinsByRun.get(run.id) ?? null : null,
          driver_contact: run.status === "out_for_delivery" && run.driver_id ? driversById.get(run.driver_id) ?? null : null,
          driver_location: run.status === "out_for_delivery" ? driverLocation : null,
          shop_run_receipts: normalizeRelation(run.shop_run_receipts).map((receipt) => ({
            ...receipt,
            photo_url: signedUrls.get(receipt.photo_path) ?? null,
          })),
        })),
      },
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireCustomer();
    const { id } = await params;
    const input = UpdateList.parse(await request.json());
    if (!Object.keys(input).length) throw new HttpError(400, "There are no Shop List changes to save.");
    const admin = supabaseAdmin();
    const { data: current, error: currentError } = await admin.from("shop_lists")
      .select("id,status").eq("id", id).eq("owner_id", user.id).maybeSingle();
    if (currentError) throw currentError;
    if (!current) throw new HttpError(404, "Shop List not found.");
    if (current.status !== "draft") throw new HttpError(409, "This Shop List can no longer be edited.");
    const update: Record<string, unknown> = {};
    if (input.name !== undefined) update.name = input.name;
    if (input.kind !== undefined) update.kind = input.kind;
    if (input.budgetCents !== undefined) update.budget_cents = input.budgetCents;
    if (input.deliveryLat !== undefined) update.delivery_lat = input.deliveryLat;
    if (input.deliveryLng !== undefined) update.delivery_lng = input.deliveryLng;
    if (input.deliveryAddressText !== undefined) update.delivery_address_text = input.deliveryAddressText;
    if (input.deliveryPhone !== undefined) {
      const normalizedPhone = input.deliveryPhone ? normalizePhone(input.deliveryPhone) : null;
      if (input.deliveryPhone && !normalizedPhone) throw new HttpError(400, "Enter a valid South African WhatsApp number.");
      update.delivery_phone_e164 = normalizedPhone;
    }
    const { data, error } = await admin.from("shop_lists")
      .update(update).eq("id", id).eq("owner_id", user.id).eq("status", "draft")
      .select("id,name,kind,budget_cents,delivery_lat,delivery_lng,delivery_address_text").single();
    if (error?.code === "PGRST204" && error.message?.includes("delivery_phone_e164")) {
      throw new HttpError(503, "Custom delivery phone is unavailable until the shop-list database migration is applied. Leave the field blank to use your registered number.");
    }
    if (error) throw error;
    return Response.json({ list: data });
  } catch (error) {
    return toResponse(error);
  }
}
