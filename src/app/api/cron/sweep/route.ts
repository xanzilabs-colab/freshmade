import { getSettings } from "@/lib/settings";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { dispatchOutbox, notifyOrderEvent, recoverVendorOrderNotifications } from "@/lib/notify";
import { transitionOrder } from "@/lib/orders";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return new Response("forbidden", { status: 403 });
  const admin = supabaseAdmin();
  const summary: Record<string, number> = {};
  const { data: closedDailyStockShops, error: dailyStockError } = await admin.rpc("close_stale_daily_stock_vendors");
  if (dailyStockError) throw dailyStockError;
  summary.dailyStockShopsClosed = Number(closedDailyStockShops ?? 0);

  const { data: expired, error: expireError } = await admin.rpc("expire_unpaid_orders");
  if (expireError) throw expireError;
  summary.expiredUnpaid = Number(expired ?? 0);

  const { data: expiredProxyApprovals, error: proxyApprovalError } = await admin.rpc("expire_proxy_approved_vendors");
  if (proxyApprovalError) throw proxyApprovalError;
  summary.expiredProxyApprovals = Number(expiredProxyApprovals ?? 0);

  const settings = await getSettings();
  const timeout = Number(settings.vendor_accept_timeout_s ?? 180);
  const { data: waiting, error } = await admin.from("orders")
    .select("id,awaiting_since,vendor_reminded_at,auto_accept_queued,vendors(whatsapp_e164)")
    .eq("status", "awaiting_vendor");
  if (error) throw error;
  const now = Date.now();
  let reminded = 0;
  let vendorExpired = 0;
  for (const order of waiting ?? []) {
    if (order.auto_accept_queued) continue;
    if (!order.awaiting_since) continue;
    const ageSeconds = (now - new Date(order.awaiting_since).getTime()) / 1000;
    if (ageSeconds >= 2 * timeout) {
      try {
        await transitionOrder({ orderId: order.id, to: "expired", actor: { role: "system" }, note: "Vendor did not respond." });
        vendorExpired += 1;
      } catch (reason) {
        console.error(`Could not expire vendor-silent order ${order.id}.`, reason);
      }
    } else if (ageSeconds >= timeout && !order.vendor_reminded_at) {
      try {
        await notifyOrderEvent(order.id, "vendor_reminder");
        const { data: marked, error: markError } = await admin.from("orders").update({ vendor_reminded_at: new Date().toISOString() })
          .eq("id", order.id).is("vendor_reminded_at", null).select("id").maybeSingle();
        if (markError) throw markError;
        if (marked) reminded += 1;
      } catch (reason) {
        console.error(`Could not remind vendor about order ${order.id}.`, reason);
      }
    }
  }
  summary.vendorReminded = reminded;
  summary.vendorExpired = vendorExpired;
  summary.vendorNoticesRecovered = await recoverVendorOrderNotifications();
  await dispatchOutbox(50);
  const { data: scheduledPayoutRequests, error: payoutScheduleError } = await admin.rpc("process_due_vendor_payouts");
  if (payoutScheduleError) throw payoutScheduleError;
  summary.scheduledVendorPayoutRequests = Number(scheduledPayoutRequests ?? 0);
  return Response.json(summary);
}
