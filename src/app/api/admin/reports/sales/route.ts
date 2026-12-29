import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { resolveAdminReportRange, type AdminReportPeriod } from "@/lib/admin-report-dates";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Report = z.object({
  summary: z.object({
    order_count: z.number(),
    completed_paid_orders: z.number(),
    completed_sales_cents: z.number(),
    service_fee_cents: z.number(),
    vendor_allocated_cents: z.number(),
    driver_allocated_cents: z.number(),
    platform_revenue_cents: z.number(),
  }),
  orders: z.array(z.object({
    id: z.string(),
    number: z.union([z.string(), z.number()]).nullable(),
    created_at: z.string(),
    status: z.string(),
    fulfilment: z.string().nullable(),
    payment_option: z.string().nullable(),
    payment_status: z.string().nullable(),
    food_subtotal: z.number().nullable(),
    discount_cents: z.number().nullable(),
    total_customer_payable: z.number().nullable(),
    service_fee: z.number().nullable(),
    delivery_fee: z.number().nullable(),
    merchant_payout: z.number().nullable(),
    driver_payout: z.number().nullable(),
    platform_revenue: z.number().nullable(),
    vendor_name: z.string().nullable(),
    customer_name: z.string().nullable(),
    payment_method: z.string().nullable(),
    provider: z.string().nullable(),
  })),
});

export async function GET(request: Request) {
  try {
    await requireRole("admin");
    const params = new URL(request.url).searchParams;
    const periodValue = params.get("period") ?? "all";
    if (!["all", "today", "week", "custom"].includes(periodValue)) {
      throw new HttpError(400, "Choose a valid report period.");
    }
    let range: ReturnType<typeof resolveAdminReportRange>;
    try {
      range = resolveAdminReportRange(
        periodValue as AdminReportPeriod,
        params.get("from"),
        params.get("to"),
      );
    } catch (error) {
      if (error instanceof RangeError) throw new HttpError(400, error.message);
      throw error;
    }
    const limit = Math.max(1, Math.min(Number(params.get("limit")) || 100, 200));
    const offset = Math.max(0, Math.min(Number(params.get("offset")) || 0, 100_000));
    const { data, error } = await supabaseAdmin().rpc("admin_sales_report", {
      p_from: range.from,
      p_to: range.to,
      p_limit: limit,
      p_offset: offset,
    });
    if (error) throw error;
    const report = Report.safeParse(data);
    if (!report.success) throw new Error("Sales report data is invalid.");
    return Response.json({ ...report.data, limit, offset }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}
