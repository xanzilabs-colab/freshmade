import { z } from "zod";
import { requireCustomer } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const VendorId = z.string().uuid();

export async function GET(_request: Request, context: { params: Promise<{ vendorId: string }> }) {
  try {
    const user = await requireCustomer();
    const vendorId = VendorId.parse((await context.params).vendorId);
    const { data, error } = await supabaseAdmin().from("customer_favorite_vendors")
      .select("vendor_id")
      .eq("customer_id", user.id)
      .eq("vendor_id", vendorId)
      .maybeSingle();
    if (error) throw error;
    return Response.json({ isFavorite: Boolean(data) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}

export async function POST(_request: Request, context: { params: Promise<{ vendorId: string }> }) {
  try {
    const user = await requireCustomer();
    const vendorId = VendorId.parse((await context.params).vendorId);
    const admin = supabaseAdmin();
    const { data: vendor, error: vendorError } = await admin.from("vendors")
      .select("id")
      .eq("id", vendorId)
      .in("status", ["active", "proxy_approved"])
      .maybeSingle();
    if (vendorError) throw vendorError;
    if (!vendor) throw new HttpError(404, "This shop is no longer available.");

    const { error } = await admin.from("customer_favorite_vendors")
      .upsert({ customer_id: user.id, vendor_id: vendorId }, { onConflict: "customer_id,vendor_id", ignoreDuplicates: true });
    if (error) throw error;
    return Response.json({ isFavorite: true });
  } catch (error) {
    return toResponse(error);
  }
}

export async function DELETE(_request: Request, context: { params: Promise<{ vendorId: string }> }) {
  try {
    const user = await requireCustomer();
    const vendorId = VendorId.parse((await context.params).vendorId);
    const { error } = await supabaseAdmin().from("customer_favorite_vendors")
      .delete()
      .eq("customer_id", user.id)
      .eq("vendor_id", vendorId);
    if (error) throw error;
    return Response.json({ isFavorite: false });
  } catch (error) {
    return toResponse(error);
  }
}
