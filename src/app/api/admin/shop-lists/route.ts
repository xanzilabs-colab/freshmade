import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Product = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(160),
  brand: z.string().trim().max(100).nullable().default(null),
  sizeLabel: z.string().trim().max(80).nullable().default(null),
  barcode: z.string().trim().max(80).nullable().default(null),
  priceCents: z.number().int().positive().max(2_147_483_647),
  imagePath: z.string().trim().max(500).nullable().default(null),
  category: z.string().trim().max(80).nullable().default(null),
  isActive: z.boolean().default(true),
});

export async function GET() {
  try {
    await requireRole("admin");
    const admin = supabaseAdmin();
    const [{ data: products, error: productError }, { data: partners, error: partnerError },
      { data: vendors, error: vendorError }, { data: settings, error: settingsError },
      { data: submissions, error: submissionsError }] = await Promise.all([
      admin.from("shop_catalogue_products").select("id,name,brand,size_label,barcode,price_cents,image_path,category,is_active").order("name").limit(500),
      admin.from("shop_run_partners").select("id,vendor_id,display_name,is_enabled,agreement_signed_at,shop_catalogue_partner_products(id,catalogue_product_id,partner_sku,barcode,price_cents,stock_qty,is_available)").order("display_name"),
      admin.from("vendors").select("id,business_name").order("business_name").limit(500),
      admin.from("platform_settings").select("key,value").in("key", ["shop_list_cash_enabled", "shop_list_fixed_hold_cents", "shop_list_delivery_fee_cents"]),
      admin.from("shop_lists")
        .select("id,owner_id,kind,name,status,payment_status,payment_option,total_cents,delivery_address_text,submitted_at,created_at")
        .in("status", ["submitted", "paid", "claimed", "shopping", "packed", "out_for_delivery", "delivered"])
        .order("submitted_at", { ascending: false }).limit(100),
    ]);
    if (productError) throw productError;
    if (partnerError) throw partnerError;
    if (vendorError) throw vendorError;
    if (settingsError) throw settingsError;
    if (submissionsError) throw submissionsError;
    const listIds = (submissions ?? []).map((submission) => submission.id);
    const ownerIds = [...new Set((submissions ?? []).map((submission) => submission.owner_id))];
    let items: { id: string; list_id: string; name: string; quantity: number }[] = [];
    let runs: { id: string; list_id: string; status: string; driver_id: string | null }[] = [];
    let customers: { id: string; full_name: string | null }[] = [];
    if (listIds.length) {
      const [{ data: itemRows, error: itemsError }, { data: runRows, error: runsError },
        { data: customerRows, error: customersError }] = await Promise.all([
        admin.from("shop_list_items").select("id,list_id,name,quantity").in("list_id", listIds).order("sort_order").limit(1000),
        admin.from("shop_runs").select("id,list_id,status,driver_id").in("list_id", listIds),
        admin.from("profiles").select("id,full_name").in("id", ownerIds),
      ]);
      if (itemsError) throw itemsError;
      if (runsError) throw runsError;
      if (customersError) throw customersError;
      items = itemRows ?? [];
      runs = runRows ?? [];
      customers = customerRows ?? [];
    }
    const values = Object.fromEntries((settings ?? []).map((setting) => [setting.key, setting.value]));
    return Response.json({
      products: products ?? [],
      partners: partners ?? [],
      vendors: vendors ?? [],
      submissions: (submissions ?? []).map((submission) => ({
        ...submission,
        customer_name: customers?.find((customer) => customer.id === submission.owner_id)?.full_name ?? "Customer",
        shop_list_items: items.filter((item) => item.list_id === submission.id),
        shop_runs: runs.find((run) => run.list_id === submission.id) ?? null,
      })),
      settings: {
        cashEnabled: values.shop_list_cash_enabled === true || values.shop_list_cash_enabled === "true",
        fixedHoldCents: Number(values.shop_list_fixed_hold_cents ?? 0),
        deliveryFeeCents: Number(values.shop_list_delivery_fee_cents ?? 1200),
      },
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    await requireRole("admin");
    const input = Product.parse(await request.json());
    const admin = supabaseAdmin();
    const values = {
      name: input.name,
      brand: input.brand,
      size_label: input.sizeLabel,
      barcode: input.barcode,
      price_cents: input.priceCents,
      image_path: input.imagePath,
      category: input.category,
      is_active: input.isActive,
    };
    const query = input.id
      ? admin.from("shop_catalogue_products").update(values).eq("id", input.id)
      : admin.from("shop_catalogue_products").insert(values);
    const { data, error } = await query.select("id,name,price_cents,is_active").single();
    if (error?.code === "23505") throw new HttpError(409, "That barcode is already assigned to a catalogue product.");
    if (error) throw error;
    return Response.json({ product: data });
  } catch (error) {
    return toResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    await requireRole("admin");
    const input = z.object({
      cashEnabled: z.boolean(),
      fixedHoldCents: z.number().int().min(0).max(2_147_483_647),
      deliveryFeeCents: z.number().int().min(0).max(2_147_483_647),
    }).parse(await request.json());
    const rows = [
      { key: "shop_list_cash_enabled", value: input.cashEnabled },
      { key: "shop_list_fixed_hold_cents", value: input.fixedHoldCents },
      { key: "shop_list_delivery_fee_cents", value: input.deliveryFeeCents },
    ];
    const { error } = await supabaseAdmin().from("platform_settings").upsert(rows, { onConflict: "key" });
    if (error) throw error;
    return Response.json({ saved: true });
  } catch (error) {
    return toResponse(error);
  }
}
