import "server-only";
import { z } from "zod";
import { supabaseAdmin } from "./supabase/admin";

const walletSchema = z.object({
  available_cents: z.number(),
  pending_cents: z.number(),
  paid_out_cents: z.number(),
});

export async function getVendorWallet(vendorId: string) {
  const { data, error } = await supabaseAdmin().rpc("vendor_wallet", { p_vendor: vendorId }).single();
  if (error) throw error;
  const wallet = walletSchema.safeParse(data);
  if (!wallet.success) throw new Error("Vendor wallet data is invalid.");
  return wallet.data;
}
