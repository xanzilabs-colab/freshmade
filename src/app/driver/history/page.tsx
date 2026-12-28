import { requireRole } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { oneRelation } from "@/lib/supabase/relations";
import { DriverHistoryTabs, type DriverHistoryRecord } from "@/components/driver/driver-history-tabs";
import { formatOrderNumber } from "@/lib/order-number";
import { displayProductName } from "@/lib/product-display";
import { HttpError } from "@/lib/errors";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function DriverHistoryPage() {
  const user = await requireRole("driver").catch((error: unknown) => {
    if (error instanceof HttpError && (error.status === 401 || error.status === 403)) {
      redirect("/driver/login");
    }
    throw error;
  });
  const admin = supabaseAdmin();
  const { data: profile, error: profileError } = await admin.from("driver_profiles")
    .select("is_demo").eq("user_id", user.id).single();
  if (profileError) throw profileError;
  const [
    { data: orders, error: ordersError },
    { data: parcels, error: parcelsError },
    { data: shopRuns, error: shopRunsError },
  ] = await Promise.all([
    admin.from("orders")
      .select("id,number,service_number,status,created_at,vendors(business_name),order_items(name_snapshot,quantity)")
      .eq("driver_id", user.id).eq("is_demo", profile.is_demo)
      .in("status", ["delivered", "collected"])
      .order("created_at", { ascending: false }).limit(100),
    admin.from("parcel_deliveries")
      .select("id,service_number,status,description,parcel_size,pickup_address,pickup_landmark,dropoff_address,dropoff_landmark,delivered_at,updated_at")
      .eq("driver_id", user.id).eq("status", "delivered")
      .order("delivered_at", { ascending: false }).limit(100),
    admin.from("shop_runs")
      .select("id,status,bag_count,updated_at,shop_lists!inner(name,kind,delivery_address_text,shop_list_items(name,quantity))")
      .eq("driver_id", user.id).in("status", ["delivered", "closed"])
      .order("updated_at", { ascending: false }).limit(100),
  ]);
  if (ordersError) throw ordersError;
  if (parcelsError) throw parcelsError;
  if (shopRunsError) throw shopRunsError;

  const orderIds = (orders ?? []).map((order) => order.id);
  const { data: walletEntries, error: walletError } = profile.is_demo && orderIds.length
    ? await admin.from("driver_demo_wallet_entries").select("order_id,amount_cents")
      .eq("driver_id", user.id).in("order_id", orderIds)
    : { data: [], error: null };
  if (walletError) throw walletError;
  const earnings = new Map((walletEntries ?? []).map((entry) => [entry.order_id, entry.amount_cents]));
  const orderRecords: DriverHistoryRecord[] = (orders ?? []).map((order) => ({
    id: order.id,
    title: oneRelation(order.vendors)?.business_name ?? "Local vendor",
    subtitle: `Order #${formatOrderNumber(order)}`,
    date: order.created_at,
    items: order.order_items.map((item) => `${item.quantity} × ${displayProductName(item.name_snapshot)}`),
    status: order.status === "collected" ? "Collection completed" : "Delivered",
    amountCents: profile.is_demo ? earnings.get(order.id) ?? 0 : null,
  }));
  const parcelRecords: DriverHistoryRecord[] = (parcels ?? []).map((parcel) => ({
    id: parcel.id,
    title: `${parcel.parcel_size[0].toUpperCase()}${parcel.parcel_size.slice(1)} parcel`,
    subtitle: parcel.service_number ?? `#${parcel.id.slice(0, 8).toUpperCase()}`,
    date: parcel.delivered_at ?? parcel.updated_at,
    items: [parcel.description],
    address: `${parcel.pickup_address}${parcel.pickup_landmark ? ` · ${parcel.pickup_landmark}` : ""} → ${parcel.dropoff_address}${parcel.dropoff_landmark ? ` · ${parcel.dropoff_landmark}` : ""}`,
    status: "Delivered",
  }));
  const shopRunRecords: DriverHistoryRecord[] = [];
  const errandRecords: DriverHistoryRecord[] = [];
  for (const run of shopRuns ?? []) {
    const list = oneRelation(run.shop_lists);
    if (!list) continue;
    const record: DriverHistoryRecord = {
      id: run.id,
      title: list.name,
      subtitle: `${list.shop_list_items.length} items · ${run.bag_count ?? 0} bags`,
      date: run.updated_at,
      items: list.shop_list_items.map((item) => `${item.quantity} × ${item.name}`),
      address: list.delivery_address_text,
      status: run.status === "closed" ? "Delivered · closed" : "Delivered",
    };
    (list.kind === "errands" ? errandRecords : shopRunRecords).push(record);
  }

  return <main className="driver-main"><div className="driver-page">
    <h1 className="driver-h1">Delivery history</h1>
    <p className="driver-sub">Orders, parcels, Shop Runs, and errands you have completed.</p>
    {profile.is_demo && <p className="driver-notice">Fictional demo deliveries. They do not represent real customers or payouts.</p>}
    <DriverHistoryTabs records={{
      orders: orderRecords,
      parcels: parcelRecords,
      "shop-runs": shopRunRecords,
      errands: errandRecords,
    }} />
  </div></main>;
}
