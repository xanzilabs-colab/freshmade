import "server-only";
import { supabaseAdmin } from "./supabase/admin";

type DriverWalletEntry = {
  order_id: string;
  order_number: number | null;
  amount_cents: number;
  status: string;
  memo: string;
  created_at: string;
};

type DriverWallet = { available_cents: number; pending_cents: number; entries: DriverWalletEntry[] };

export async function getDriverWallet(userId: string, isDemo: boolean): Promise<DriverWallet> {
  if (!isDemo) {
    return { available_cents: 0, pending_cents: 0, entries: [] };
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
    ? await supabaseAdmin().from("orders").select("id,number").in("id", orderIds)
    : { data: [], error: null };
  if (ordersError) throw ordersError;
  const orderNumbers = new Map((orders ?? []).map((order) => [order.id, order.number]));
  const activity: DriverWalletEntry[] = entries.map((entry) => ({ ...entry, order_number: orderNumbers.get(entry.order_id) ?? null }));
  return {
    available_cents: entries.filter((entry) => entry.status === "available").reduce((total, entry) => total + entry.amount_cents, 0),
    pending_cents: entries.filter((entry) => entry.status === "pending").reduce((total, entry) => total + entry.amount_cents, 0),
    entries: activity,
  };
}
