import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { resolveAdminReportRange, type AdminReportPeriod } from "@/lib/admin-report-dates";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Report = z.object({
  grossSalesCents: z.number(),
  orderRevenueCents: z.number(),
  subscriptionRevenueCents: z.number(),
  platformRevenueCents: z.number(),
  resolvedRefundCents: z.number(),
  allocatedRefundCents: z.number(),
  netPlatformRevenueCents: z.number(),
  vendorAllocatedCents: z.number(),
  driverAllocatedCents: z.number(),
  vendorWalletOwedCents: z.number(),
  driverWalletOwedCents: z.number(),
  vendorSubscriptionArrearsCents: z.number(),
  pendingSubscriptionCount: z.number(),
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
    const { data, error } = await supabaseAdmin().rpc("admin_revenue_report", {
      p_from: range.from,
      p_to: range.to,
    });
    if (error) throw error;
    const report = Report.safeParse(data);
    if (!report.success) throw new Error("Revenue report data is invalid.");
    return Response.json({ ...report.data, range }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}
