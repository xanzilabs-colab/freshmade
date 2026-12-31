import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { vendorPayoutScheduleEligibility } from "@/lib/vendor-payout-schedule";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { onlyPayShapEnabled } from "@/lib/env";

const ScheduleInput = z.discriminatedUnion("frequency", [
  z.object({
    frequency: z.literal("weekly"),
    weeklyDay: z.number().int().min(1).max(7),
  }),
  z.object({
    frequency: z.literal("monthly"),
    monthlyDay: z.number().int().min(1).max(31),
  }),
]);

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { vendor } = await requireVendor();
    if (onlyPayShapEnabled()) {
      return Response.json({ payoutsDisabled: true, schedule: null, bankDetailsSaved: false, eligible: false });
    }
    const admin = supabaseAdmin();
    const [{ data: profile, error: profileError }, { data: schedule, error: scheduleError }, { data: bank, error: bankError }] = await Promise.all([
      admin.from("vendors")
        .select("status,is_demo,created_at,status_changed_at,proxy_approved_at")
        .eq("id", vendor.id).single(),
      admin.from("vendor_payout_schedules")
        .select("vendor_id,frequency,weekly_day,monthly_day,enabled,next_run_at,last_attempt_at,last_request_id,last_result")
        .eq("vendor_id", vendor.id).maybeSingle(),
      admin.from("vendor_private")
        .select("bank_name,account_holder,account_number_enc")
        .eq("vendor_id", vendor.id).maybeSingle(),
    ]);
    if (profileError) throw profileError;
    if (scheduleError) throw scheduleError;
    if (bankError) throw bankError;
    const eligibility = vendorPayoutScheduleEligibility({
      status: profile.status,
      isDemo: profile.is_demo,
      createdAt: profile.created_at,
      statusChangedAt: profile.status_changed_at,
      proxyApprovedAt: profile.proxy_approved_at,
    });
    return Response.json({
      schedule,
      bankDetailsSaved: Boolean(bank?.bank_name && bank.account_holder && bank.account_number_enc),
      ...eligibility,
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const { vendor } = await requireVendor();
    if (onlyPayShapEnabled()) throw new HttpError(409, "Vendor payouts are disabled in PayShap-only mode.");
    const input = ScheduleInput.parse(await request.json());
    const admin = supabaseAdmin();
    const [{ data: profile, error: profileError }, { data: bank, error: bankError }] = await Promise.all([
      admin.from("vendors")
        .select("status,is_demo,created_at,status_changed_at,proxy_approved_at")
        .eq("id", vendor.id).single(),
      admin.from("vendor_private")
        .select("bank_name,account_holder,account_number_enc")
        .eq("vendor_id", vendor.id).maybeSingle(),
    ]);
    if (profileError) throw profileError;
    if (bankError) throw bankError;
    const eligibility = vendorPayoutScheduleEligibility({
      status: profile.status,
      isDemo: profile.is_demo,
      createdAt: profile.created_at,
      statusChangedAt: profile.status_changed_at,
      proxyApprovedAt: profile.proxy_approved_at,
    });
    if (!eligibility.eligible) throw new HttpError(409, eligibility.reason ?? "Your shop is not eligible to schedule payouts.");
    if (!bank?.bank_name || !bank.account_holder || !bank.account_number_enc) {
      throw new HttpError(409, "Add and save your payout bank details before scheduling payouts.");
    }

    const { data, error } = await admin.rpc("save_vendor_payout_schedule", {
      p_vendor_id: vendor.id,
      p_frequency: input.frequency,
      p_weekly_day: input.frequency === "weekly" ? input.weeklyDay : null,
      p_monthly_day: input.frequency === "monthly" ? input.monthlyDay : null,
    });
    if (error) {
      const messages: Record<string, string> = {
        vendor_not_found: "Your shop could not be found.",
        vendor_inactive: "Your shop must be approved and operating to schedule payouts.",
        vendor_not_eligible: "Payout scheduling is available after your shop has operated for more than 30 days.",
        invalid_payout_schedule: "Choose a valid payout schedule.",
      };
      if (messages[error.message]) throw new HttpError(409, messages[error.message]);
      throw error;
    }
    return Response.json({ schedule: data }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}

export async function DELETE() {
  try {
    const { vendor } = await requireVendor();
    if (onlyPayShapEnabled()) return Response.json({ payoutsDisabled: true, schedule: null });
    const { data, error } = await supabaseAdmin().from("vendor_payout_schedules")
      .update({ enabled: false })
      .eq("vendor_id", vendor.id)
      .select("vendor_id,frequency,weekly_day,monthly_day,enabled,next_run_at,last_attempt_at,last_request_id,last_result")
      .maybeSingle();
    if (error) throw error;
    return Response.json({ schedule: data }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}
