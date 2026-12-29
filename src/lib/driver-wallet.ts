import "server-only";
import { z } from "zod";
import { supabaseAdmin } from "./supabase/admin";

const WalletTotals = z.object({ available_cents: z.number(), pending_cents: z.number() });

type DriverWalletEntry = {
  id: string;
  order_id: string | null;
  parcel_id: string | null;
  shop_run_id: string | null;
  entry_type: string;
  order_number: string | null;
  amount_cents: number;
  status: string;
  memo: string;
  created_at: string;
};

type DriverWallet = { available_cents: number; pending_cents: number; entries: DriverWalletEntry[] };

export async function getDriverWallet(userId: string, isDemo: boolean): Promise<DriverWallet> {
  if (!isDemo) {
    const [{ data: entries, error }, { data: totals, error: totalsError }] = await Promise.all([
      supabaseAdmin().from("driver_ledger_entries")
        .select("id,order_id,parcel_id,shop_run_id,entry_type,amount_cents,available_at,memo,created_at")
        .eq("driver_id", userId).is("voided_at", null).order("created_at", { ascending: false }).limit(100),
      supabaseAdmin().rpc("driver_wallet_totals", { p_driver: userId }).single(),
    ]);
    if (error) throw error;
    if (totalsError) throw totalsError;
    const walletTotals = WalletTotals.parse(totals);
    const rows = entries ?? [];
    const orderIds = [...new Set(rows.map((entry) => entry.order_id).filter((id): id is string => Boolean(id)))];
    const { data: orders, error: orderError } = orderIds.length
      ? await supabaseAdmin().from("orders").select("id,number,service_number").in("id", orderIds)
      : { data: [], error: null };
    if (orderError) throw orderError;
    const orderNumbers = new Map((orders ?? []).map((order) => [order.id, order.service_number ?? String(order.number)]));
    const now = Date.now();
    return {
      available_cents: walletTotals.available_cents,
      pending_cents: walletTotals.pending_cents,
      entries: rows.map((entry) => ({
        ...entry,
        id: entry.id,
        order_id: entry.order_id,
        parcel_id: entry.parcel_id,
        order_number: entry.order_id ? orderNumbers.get(entry.order_id) ?? null : null,
        status: entry.amount_cents < 0 ? "payout" : entry.available_at && Date.parse(entry.available_at) <= now ? "available" : "pending",
      })),
    };
  }

  const { data, error } = await supabaseAdmin().from("driver_demo_wallet_entries")
    .select("order_id,amount_cents,status,memo,created_at")
    .eq("driver_id", userId)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) throw error;
  const entries = data ?? [];
  const orderIds = entries.map((entry) => entry.order_id);
  const { data: orders, error: ordersError } = orderIds.length
    ? await supabaseAdmin().from("orders").select("id,number,service_number").in("id", orderIds)
    : { data: [], error: null };
  if (ordersError) throw ordersError;
  const orderNumbers = new Map((orders ?? []).map((order) => [order.id, order.service_number ?? String(order.number)]));
  const activity: DriverWalletEntry[] = entries.map((entry) => ({
    ...entry,
    id: entry.order_id,
    parcel_id: null,
    shop_run_id: null,
    entry_type: "earning",
    order_number: orderNumbers.get(entry.order_id) ?? null,
  }));
  return {
    available_cents: entries.filter((entry) => entry.status === "available").reduce((total, entry) => total + entry.amount_cents, 0),
    pending_cents: entries.filter((entry) => entry.status === "pending").reduce((total, entry) => total + entry.amount_cents, 0),
    entries: activity,
  };
}
