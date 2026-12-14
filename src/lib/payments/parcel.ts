import "server-only";

import { notifyParcelEvent } from "@/lib/notify";
import { supabaseAdmin } from "@/lib/supabase/admin";

export async function markParcelOnlinePaymentPaid(parcelId: string, provider: string, providerReference: string) {
  const admin = supabaseAdmin();
  const { data: updated, error: updateError } = await admin.from("parcel_deliveries")
    .update({
      payment_status: "paid",
      payment_provider: provider,
      provider_reference: providerReference,
    })
    .eq("id", parcelId)
    .neq("payment_status", "paid")
    .select("id,status")
    .maybeSingle();
  if (updateError) throw updateError;

  let status = updated?.status;
  if (!updated) {
    const { data: current, error: currentError } = await admin.from("parcel_deliveries")
      .select("status,payment_status").eq("id", parcelId).maybeSingle();
    if (currentError) throw currentError;
    if (!current || current.payment_status !== "paid") throw new Error("Parcel payment could not be applied.");
    status = current.status;
  }
  if (status === "requested") await notifyParcelEvent(parcelId, "requested");
}

export async function markParcelOnlinePaymentFailed(parcelId: string, provider: string, providerReference: string) {
  const { error } = await supabaseAdmin().from("parcel_deliveries")
    .update({ status: "cancelled", payment_status: "failed", payment_provider: provider, provider_reference: providerReference })
    .eq("id", parcelId).eq("payment_status", "pending").eq("status", "requested");
  if (error) throw error;
}
