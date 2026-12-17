import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { getVendorWallet } from "@/lib/vendor-wallet";

const Purchase = z.object({
  pricingId: z.string().uuid(),
  paymentMethod: z.enum(["earnings", "paystack"]),
  customDays: z.number().int().min(8).max(365).optional(),
});

export async function GET() {
  try {
    const { vendor } = await requireVendor();
    const admin = supabaseAdmin();
    const [{ data: pricing, error: pricingError }, { data: boosts, error: boostsError }] = await Promise.all([
      admin.from("boost_pricing").select("id,option_type,label,duration_hours,duration_days,price_cents,discount_from_days,discount_percent,is_active").eq("is_active", true).order("duration_hours").order("duration_days"),
      admin.from("vendor_boosts").select("id,starts_at,ends_at,duration_days,duration_hours,price_cents,payment_method,status,created_at").eq("vendor_id", vendor.id).order("created_at", { ascending: false }).limit(50),
    ]);
    if (pricingError) throw pricingError;
    if (boostsError) throw boostsError;
    const wallet = await getVendorWallet(vendor.id);
    return Response.json({ pricing: pricing ?? [], boosts: boosts ?? [], wallet });
  } catch (error) {
    return toResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const { vendor } = await requireVendor();
    const input = Purchase.parse(await request.json());
    if (input.paymentMethod === "paystack") {
      throw new HttpError(501, "Online boost checkout is not connected in this phase.", "boost_online_not_available");
    }

    const admin = supabaseAdmin();
    const { data: option, error: optionError } = await admin.from("boost_pricing")
      .select("id,label,option_type,duration_hours,duration_days,price_cents,discount_from_days,discount_percent,is_active")
      .eq("id", input.pricingId).eq("is_active", true).single();
    if (optionError) throw optionError;

    let durationHours = option.duration_hours as number | null;
    let durationDays = option.duration_days as number | null;
    let priceCents = Number(option.price_cents);
    if (option.option_type === "custom_per_day") {
      if (!input.customDays) throw new HttpError(400, "Custom boost requires a day count.", "custom_days_required");
      durationDays = input.customDays;
      durationHours = null;
      priceCents = input.customDays * priceCents;
      if (option.discount_from_days && input.customDays >= option.discount_from_days) {
        priceCents = Math.round(priceCents * (1 - Number(option.discount_percent) / 100));
      }
    }

    const wallet = await getVendorWallet(vendor.id);
    if (wallet.available_cents < priceCents) {
      throw new HttpError(409, "Your earnings balance is too low.", "insufficient_earnings");
    }

    const interval = durationHours ? `${durationHours} hours` : `${durationDays ?? 0} days`;
    const { error: ledgerError } = await admin.from("ledger_entries").insert({
      vendor_id: vendor.id,
      type: "boost_purchase",
      amount_cents: -priceCents,
      available_at: new Date().toISOString(),
      memo: `Boost purchase: ${option.label}`,
    });
    if (ledgerError) throw ledgerError;

    const { data: boostId, error: boostError } = await admin.rpc("extend_or_start_boost", {
      v_id: vendor.id,
      add_interval: interval,
      p_price: priceCents,
      p_method: "earnings",
      p_ref: randomUUID(),
    });
    if (boostError) throw boostError;
    return Response.json({ boostId });
  } catch (error) {
    return toResponse(error);
  }
}
