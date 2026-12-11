import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { oneRelation } from "@/lib/supabase/relations";

const Action = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("subscription"),
    merchantId: z.string().uuid(),
    plan: z.enum(["daily", "weekly"]),
    paymentMethod: z.enum(["cash", "eft"]),
    reference: z.string().trim().max(100).optional(),
  }),
  z.object({
    action: z.literal("driver_settlement"),
    driverId: z.string().uuid(),
    amount: z.number().positive(),
    reference: z.string().trim().max(100).optional(),
  }),
  z.object({
    action: z.literal("merchant_settlement"),
    merchantId: z.string().uuid(),
    amount: z.number().positive(),
    reference: z.string().trim().max(100).optional(),
  }),
]);

export async function GET() {
  try {
    await requireRole("admin");
    const admin = supabaseAdmin();
    const [{ data: vendors, error: vendorsError }, { data: drivers, error: driversError }, { data: orders, error: ordersError }, { data: merchantSettlements, error: merchantSettlementsError }, { data: driverSettlements, error: driverSettlementsError }] = await Promise.all([
      admin.from("vendors").select("id,business_name,subscription_plan,subscription_ends_at,is_store_active").order("business_name"),
      admin.from("driver_profiles").select("user_id,display_name,unremitted_cash_debt,is_cod_enabled").order("display_name"),
      admin.from("orders")
        .select("vendor_id,merchant_payout,status,payment_option,checkout_groups(payment_status,payment_method)")
        .in("status", ["delivered", "collected"]),
      admin.from("merchant_payout_settlements").select("merchant_id,amount,reference,created_at").order("created_at", { ascending: false }),
      admin.from("driver_cash_settlements").select("driver_id,amount,reference,created_at").order("created_at", { ascending: false }),
    ]);
    if (vendorsError) throw vendorsError;
    if (driversError) throw driversError;
    if (ordersError) throw ordersError;
    if (merchantSettlementsError) throw merchantSettlementsError;
    if (driverSettlementsError) throw driverSettlementsError;

    const settledByMerchant = new Map<string, number>();
    for (const settlement of merchantSettlements ?? []) {
      settledByMerchant.set(settlement.merchant_id, (settledByMerchant.get(settlement.merchant_id) ?? 0) + Number(settlement.amount));
    }
    const owedByMerchant = new Map<string, number>();
    for (const order of orders ?? []) {
      const group = oneRelation(order.checkout_groups);
      if (!group || !["paid", "partially_refunded"].includes(group.payment_status) || !["card", "eft"].includes(group.payment_method) || order.payment_option === "card_delivery") continue;
      owedByMerchant.set(order.vendor_id, (owedByMerchant.get(order.vendor_id) ?? 0) + Number(order.merchant_payout));
    }

    return Response.json({
      merchants: (vendors ?? []).map((vendor) => {
        const owed = owedByMerchant.get(vendor.id) ?? 0;
        const settled = settledByMerchant.get(vendor.id) ?? 0;
        return { ...vendor, payoutOwed: Math.max(0, owed - settled), payoutSettled: settled };
      }),
      drivers: (drivers ?? []).map((driver) => ({
        ...driver,
        settlements: (driverSettlements ?? []).filter((settlement) => settlement.driver_id === driver.user_id),
      })),
      merchantSettlements: merchantSettlements ?? [],
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireRole("admin");
    const input = Action.parse(await request.json());
    const admin = supabaseAdmin();
    if (input.action === "subscription") {
      const { data, error } = await admin.rpc("activate_merchant_subscription", {
        p_merchant: input.merchantId,
        p_plan: input.plan,
        p_payment_method: input.paymentMethod,
        p_reference: input.reference ?? null,
        p_actor: user.id,
      });
      if (error) throw error;
      return Response.json({ periodEnd: data });
    }
    if (input.action === "driver_settlement") {
      const { data, error } = await admin.rpc("settle_driver_cash", {
        p_driver: input.driverId,
        p_amount: input.amount,
        p_reference: input.reference ?? null,
        p_actor: user.id,
      });
      if (error) {
        if (error.message === "settlement_exceeds_debt") throw new HttpError(409, "Settlement cannot exceed the driver's outstanding debt.");
        throw error;
      }
      return Response.json({ remainingDebt: data });
    }
    const { data, error } = await admin.rpc("settle_merchant_payout", {
      p_merchant: input.merchantId,
      p_amount: input.amount,
      p_reference: input.reference ?? null,
      p_actor: user.id,
    });
    if (error) {
      if (error.message === "settlement_exceeds_balance") throw new HttpError(409, "Settlement cannot exceed the vendor payout balance.");
      throw error;
    }
    return Response.json({ remainingBalance: data });
  } catch (error) {
    return toResponse(error);
  }
}
