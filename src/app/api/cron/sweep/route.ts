import { getSettings } from "@/lib/settings";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { dispatchOutbox, notifyOrderEvent, processNewVendorOrder, recoverVendorOrderNotifications } from "@/lib/notify";
import { transitionOrder } from "@/lib/orders";
import { isMissingScheduledShopSchema } from "@/lib/shop-scheduling";
import { onlyPayShapEnabled } from "@/lib/env";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return new Response("forbidden", { status: 403 });
  const admin = supabaseAdmin();
  const summary: Record<string, number> = {};
  const { data: expiredStores, error: expiredStoresError } = await admin.rpc("deactivate_expired_stores");
  if (expiredStoresError) throw expiredStoresError;
  summary.expiredStoresDeactivated = Number(expiredStores ?? 0);

  const { data: expiredVendorSubscriptions, error: expiredVendorSubscriptionsError } = await admin.rpc("expire_pending_vendor_subscriptions");
  if (expiredVendorSubscriptionsError) throw expiredVendorSubscriptionsError;
  summary.vendorSubscriptionCheckoutsExpired = Number(expiredVendorSubscriptions ?? 0);

  const { data: lockedVendorCategories, error: lockedVendorCategoriesError } = await admin.rpc("lock_expired_vendor_categories");
  if (lockedVendorCategoriesError) throw lockedVendorCategoriesError;
  summary.vendorCategoriesLocked = Number(lockedVendorCategories ?? 0);

  const { data: closedDailyStockShops, error: dailyStockError } = await admin.rpc("close_stale_daily_stock_vendors");
  if (dailyStockError) throw dailyStockError;
  summary.dailyStockShopsClosed = Number(closedDailyStockShops ?? 0);

  const { data: expired, error: expireError } = await admin.rpc("expire_unpaid_orders");
  if (expireError) throw expireError;
  summary.expiredUnpaid = Number(expired ?? 0);

  const { data: expiredPayShap, error: expiredPayShapError } = await admin.rpc("cancel_expired_payshap_orders");
  if (expiredPayShapError) throw expiredPayShapError;
  summary.expiredPayShap = Number(expiredPayShap ?? 0);

  const { data: expiredProxyApprovals, error: proxyApprovalError } = await admin.rpc("expire_proxy_approved_vendors");
  if (proxyApprovalError) throw proxyApprovalError;
  summary.expiredProxyApprovals = Number(expiredProxyApprovals ?? 0);

  const { data: refreshedSnapshots, error: snapshotError } = await admin.rpc("refresh_all_section_snapshots");
  if (snapshotError) throw snapshotError;
  summary.sectionSnapshotsRefreshed = Number(refreshedSnapshots ?? 0);

  const { data: refreshedMarketRankings, error: marketRankingError } = await admin.rpc("refresh_market_listing_rankings");
  if (marketRankingError) throw marketRankingError;
  summary.marketListingRankingsCreated = Number(refreshedMarketRankings ?? 0);

  const { data: refreshedPopularShopRankings, error: popularShopRankingError } = await admin.rpc("refresh_market_shop_popular_rankings");
  if (popularShopRankingError) throw popularShopRankingError;
  summary.popularShopRankingsCreated = Number(refreshedPopularShopRankings ?? 0);

  const { data: expiredVisibilityBookings, error: visibilityError } = await admin.rpc("expire_shop_visibility_bookings");
  if (visibilityError) throw visibilityError;
  summary.shopVisibilityBookingsExpired = Number(expiredVisibilityBookings ?? 0);

  const { data: releasedShopRunClaims, error: shopRunClaimError } = await admin.rpc("release_expired_shop_run_claims");
  if (shopRunClaimError) throw shopRunClaimError;
  summary.shopRunClaimsReleased = Number(releasedShopRunClaims ?? 0);

  const settings = await getSettings();
  const timeout = Number(settings.vendor_accept_timeout_s ?? 180);
  const { data: waiting, error } = await admin.from("orders")
    .select("id,awaiting_since,vendor_reminded_at,auto_accept_queued,vendors(whatsapp_e164)")
    .in("status", ["confirmed", "awaiting_vendor"]);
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

  const scheduledShopOrdersQuery = await admin.from("orders")
    .select("id,vendor_id,status,scheduled_release_at,scheduled_released_at")
    .in("status", ["scheduled", "awaiting_vendor"])
    .lte("scheduled_release_at", new Date().toISOString())
    .is("scheduled_released_at", null)
    .order("scheduled_release_at", { ascending: true })
    .limit(100);
  if (scheduledShopOrdersQuery.error && !isMissingScheduledShopSchema(scheduledShopOrdersQuery.error)) {
    throw scheduledShopOrdersQuery.error;
  }
  if (scheduledShopOrdersQuery.error) {
    console.warn("Scheduled Shop migration is not applied; skipping scheduled-order releases.");
  }
  let scheduledShopOrdersReleased = 0;
  for (const order of scheduledShopOrdersQuery.data ?? []) {
    if (order.status === "scheduled") {
      const { data: open, error: openError } = await admin.rpc("vendor_is_open_now", { p_vendor: order.vendor_id });
      if (openError) throw openError;
      if (!open) continue;

      const { data: released, error: releaseError } = await admin.from("orders")
        .update({ status: "awaiting_vendor", awaiting_since: new Date().toISOString() })
        .eq("id", order.id).eq("status", "scheduled").select("id").maybeSingle();
      if (releaseError) throw releaseError;
      if (!released) continue;
      const { error: eventError } = await admin.from("order_events").insert({
        order_id: order.id,
        actor_role: "system",
        from_status: "scheduled",
        to_status: "awaiting_vendor",
        note: "Scheduled Shop order released to the vendor.",
      });
      if (eventError) throw eventError;
      scheduledShopOrdersReleased += 1;
    }

    await processNewVendorOrder(order.id);
    const { error: markReleasedError } = await admin.from("orders")
      .update({ scheduled_released_at: new Date().toISOString() })
      .eq("id", order.id).is("scheduled_released_at", null);
    if (markReleasedError) throw markReleasedError;
  }
  summary.scheduledShopOrdersReleased = scheduledShopOrdersReleased;

  await dispatchOutbox(50);
  if (!onlyPayShapEnabled()) {
    const { data: scheduledPayoutRequests, error: payoutScheduleError } = await admin.rpc("process_due_vendor_payouts");
    if (payoutScheduleError) throw payoutScheduleError;
    summary.scheduledVendorPayoutRequests = Number(scheduledPayoutRequests ?? 0);
  } else {
    summary.scheduledVendorPayoutRequests = 0;
  }
  return Response.json(summary);
}
