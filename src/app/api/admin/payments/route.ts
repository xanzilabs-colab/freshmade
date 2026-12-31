import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { onlyPayShapEnabled } from "@/lib/env";

const Save = z.object({
  action: z.literal("save_business"),
  recipientName: z.string().trim().min(2).max(120),
  shapId: z.string().trim().min(3).max(80),
});

const Confirm = z.object({
  action: z.literal("confirm"),
  orderId: z.string().uuid().optional(),
  parcelId: z.string().uuid().optional(),
  shopListId: z.string().uuid().optional(),
});

const Settle = z.object({
  action: z.literal("settle_vendor_fees"),
  vendorId: z.string().uuid(),
});

export async function GET() {
  try {
    const user = await requireRole("admin");
    const admin = supabaseAdmin();
    const [{ data: setting, error: settingError }, { data: orders, error: ordersError }, { data: parcels, error: parcelsError }, { data: shopLists, error: shopListsError }, { data: feeLedger, error: feeLedgerError }] = await Promise.all([
      admin.from("payshap_settings").select("recipient_name,shap_id,updated_at").eq("id", true).maybeSingle(),
      admin.from("orders")
        .select("id,number,service_number,status,total_cents,payshap_recipient_name,payshap_recipient_shap_id,payshap_reference,payshap_expires_at,payshap_confirmed_at,customer_id,vendor_id,created_at")
        .eq("status", "awaiting_payment_confirmation")
        .order("created_at", { ascending: false })
        .limit(500),
      admin.from("parcel_deliveries")
        .select("id,service_number,status,fare_cents,payshap_recipient_name,payshap_recipient_shap_id,payshap_reference,payshap_expires_at,payshap_confirmed_at,customer_id,requested_at")
        .not("payshap_reference", "is", null)
        .in("status", ["requested"])
        .order("requested_at", { ascending: false })
        .limit(500),
      admin.from("shop_lists")
        .select("id,name,total_cents,payment_status,payshap_recipient_name,payshap_recipient_shap_id,payshap_reference,payshap_expires_at,payshap_confirmed_at,owner_id,created_at")
        .eq("status", "claimed")
        .not("payshap_reference", "is", null)
        .order("created_at", { ascending: false })
        .limit(500),
      admin.from("payshap_vendor_fee_ledger")
        .select("id,vendor_id,order_id,amount_cents,reason,created_at,settled_at")
        .is("settled_at", null)
        .order("created_at", { ascending: false })
        .limit(1000),
    ]);
    if (settingError) throw settingError;
    if (ordersError) throw ordersError;
    if (parcelsError) throw parcelsError;
    if (shopListsError) throw shopListsError;
    if (feeLedgerError) throw feeLedgerError;
    return Response.json({
      onlyPayShap: onlyPayShapEnabled(),
      setting: setting ? { recipientName: setting.recipient_name, shapId: setting.shap_id, updatedAt: setting.updated_at } : null,
      confirmationQueue: orders ?? [],
      parcelConfirmationQueue: parcels ?? [],
      shopListConfirmationQueue: shopLists ?? [],
      unsettledFees: feeLedger ?? [],
      adminId: user.id,
    });
  } catch (error) {
    return toResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireRole("admin");
    const input = Save.or(Confirm).or(Settle).parse(await request.json());
    const admin = supabaseAdmin();
    if (input.action === "settle_vendor_fees") {
      const { data, error } = await admin.rpc("settle_payshap_vendor_fees", {
        p_vendor: input.vendorId,
        p_actor: user.id,
      });
      if (error) throw error;
      return Response.json({ settledCount: data });
    }
    if (input.action === "save_business") {
      const { error } = await admin.from("payshap_settings").upsert({
        id: true,
        recipient_name: input.recipientName,
        shap_id: input.shapId,
        updated_at: new Date().toISOString(),
        updated_by: user.id,
      }, { onConflict: "id" });
      if (error) throw error;
      return Response.json({ saved: true });
    }
    if (!input.orderId && input.parcelId) {
      const { data: parcel, error: parcelError } = await admin.from("parcel_deliveries")
        .select("id,status,payshap_expires_at,payshap_confirmed_at")
        .eq("id", input.parcelId).maybeSingle();
      if (parcelError) throw parcelError;
      if (!parcel) throw new HttpError(404, "Parcel not found.");
      if (parcel.payshap_confirmed_at) return Response.json({ confirmed: true, alreadyConfirmed: true });
      if (parcel.status === "cancelled") throw new HttpError(409, "This parcel was cancelled.");
      if (parcel.payshap_expires_at && parcel.payshap_expires_at <= new Date().toISOString()) {
        throw new HttpError(409, "The 15-minute payment confirmation window has expired.");
      }
      const { error } = await admin.from("parcel_deliveries").update({
        payment_status: "paid",
        payshap_confirmed_by: user.id,
        payshap_confirmed_at: new Date().toISOString(),
      }).eq("id", input.parcelId).eq("payment_status", "unpaid");
      if (error) throw error;
      return Response.json({ confirmed: true, parcelId: input.parcelId });
    }
    if (!input.orderId && input.shopListId) {
      const { data: list, error: listError } = await admin.from("shop_lists")
        .select("id,status,payment_status,payshap_expires_at,payshap_confirmed_at")
        .eq("id", input.shopListId).maybeSingle();
      if (listError) throw listError;
      if (!list) throw new HttpError(404, "Shop List not found.");
      if (list.payshap_confirmed_at) return Response.json({ confirmed: true, alreadyConfirmed: true });
      if (list.payshap_expires_at && list.payshap_expires_at <= new Date().toISOString()) {
        throw new HttpError(409, "The 15-minute payment confirmation window has expired.");
      }
      const { error } = await admin.from("shop_lists").update({
        payment_status: "paid",
        payshap_confirmed_by: user.id,
        payshap_confirmed_at: new Date().toISOString(),
      }).eq("id", input.shopListId).eq("payment_status", "unpaid");
      if (error) throw error;
      return Response.json({ confirmed: true, shopListId: input.shopListId });
    }
    if (!input.orderId) throw new HttpError(400, "Choose an order, parcel or Shop List.");
    const { data, error } = await admin.rpc("confirm_payshap_payment", {
      p_order: input.orderId,
      p_actor: user.id,
    });
    if (error) {
      const messages: Record<string, string> = {
        order_cancelled: "This order was cancelled.",
        payment_confirmation_expired: "The 15-minute payment confirmation window has expired.",
        payment_confirmation_not_pending: "This payment is no longer awaiting confirmation.",
        not_payshap: "This order was not paid with PayShap.",
      };
      throw new HttpError(409, messages[error.message] ?? "Could not confirm the PayShap payment.");
    }
    return Response.json({ confirmed: data });
  } catch (error) {
    return toResponse(error);
  }
}
