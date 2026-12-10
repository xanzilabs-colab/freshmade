import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { z } from "zod";
import { vendorOrderLoad } from "@/lib/vendor-order-load";
import { advanceVendorOrderQueue } from "@/lib/notify";

const Action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("checkin"), open: z.boolean() }),
  z.object({ action: z.literal("pause_orders"), paused: z.boolean() }),
  z.object({ action: z.literal("submit") }),
  z.object({
    action: z.literal("legal_agreements"),
    agreedToVendorTerms: z.boolean(),
    agreedToFoodSafety: z.boolean(),
  }),
]);

export async function GET() {
  try {
    const { vendor } = await requireVendor();
    const admin = supabaseAdmin();
    const [{ count: items, error: itemsError }, { count: hours, error: hoursError }, { data: pin, error: pinError }, { data: wallet, error: walletError }, { data: orders, error: ordersError }, { data: activeOrders, error: activeOrdersError }] = await Promise.all([
      admin.from("products").select("id,product_images!inner(id)", { count: "exact", head: true }).eq("vendor_id", vendor.id).is("deleted_at", null).eq("is_available", true),
      admin.from("vendor_hours").select("id", { count: "exact", head: true }).eq("vendor_id", vendor.id),
      admin.from("vendor_private").select("location_confirmed_at,bank_name,account_type,account_holder,account_number_enc,branch_code,id_doc_path,selfie_path,bank_proof_path").eq("vendor_id", vendor.id).maybeSingle(),
      admin.rpc("vendor_wallet", { p_vendor: vendor.id }).single(),
      admin.from("orders").select("id,status,total_cents").eq("vendor_id", vendor.id).gte("created_at", new Date(new Date().setHours(0, 0, 0, 0)).toISOString()),
      admin.from("orders").select("id").eq("vendor_id", vendor.id).in("status", ["pending_payment", "awaiting_vendor", "preparing"]),
    ]);
    const queryError = itemsError ?? hoursError ?? pinError ?? walletError ?? ordersError ?? activeOrdersError;
    if (queryError) throw queryError;
    const bank = Boolean(pin?.bank_name && pin.account_type && pin.account_holder && pin.account_number_enc && pin.branch_code);
    return Response.json({
      vendor,
      completeness: {
        items: (items ?? 0) > 0,
        hours: (hours ?? 0) > 0,
        location: Boolean(pin?.location_confirmed_at),
        bank,
        idDocument: Boolean(pin?.id_doc_path),
        selfie: Boolean(pin?.selfie_path),
        bankProof: Boolean(pin?.bank_proof_path),
        complianceDueAt: vendor.compliance_documents_due_at ?? null,
        agreedToVendorTerms: Boolean(vendor.agreed_to_vendor_terms),
        agreedToFoodSafety: Boolean(vendor.agreed_to_food_safety),
        legalSignatureTimestamp: vendor.legal_signature_timestamp ?? null,
      },
      wallet,
      orders: orders ?? [],
      orderLoad: {
        activeOrders: activeOrders?.length ?? 0,
        ...vendorOrderLoad(activeOrders?.length ?? 0, vendor.auto_accept_volume_limit, vendor.max_active_orders),
      },
    });
  } catch (error) { return toResponse(error); }
}

export async function POST(request: Request) {
  try {
    const { user, vendor } = await requireVendor();
    const input = Action.parse(await request.json());
    const admin = supabaseAdmin();
    if (input.action === "submit") {
      const { error } = await admin.rpc("submit_vendor_for_review", { p_vendor: vendor.id, p_actor: user.id });
      if (error?.message.includes("vendor_legal_agreements_required")) throw new HttpError(409, "Accept both legal agreements before submitting your shop for review.");
      if (error?.message.includes("setup_incomplete")) throw new HttpError(409, "Complete all setup steps before submitting for review.");
      if (error?.message.includes("vendor_not_draft")) throw new HttpError(409, "This shop is no longer a draft.");
      if (error) throw error;
      const { data: submitted, error: submittedError } = await admin.from("vendors")
        .select("status,proxy_approved_at").eq("id", vendor.id).single();
      if (submittedError) throw submittedError;
      return Response.json({ status: submitted.status, proxyApprovedAt: submitted.proxy_approved_at });
    }
    if (input.action === "legal_agreements") {
      if (!["draft", "pending_review", "proxy_approved", "active", "suspended", "revoked", "rejected"].includes(vendor.status)) {
        throw new HttpError(409, "Legal agreements cannot be updated for this shop status.");
      }
      const { data: updated, error } = await admin.from("vendors").update({
        agreed_to_vendor_terms: input.agreedToVendorTerms,
        agreed_to_food_safety: input.agreedToFoodSafety,
        legal_signature_timestamp: input.agreedToVendorTerms && input.agreedToFoodSafety
          ? new Date().toISOString()
          : null,
        ...(!input.agreedToVendorTerms || !input.agreedToFoodSafety
          ? { is_checked_in: false, checked_in_at: null }
          : {}),
      }).eq("id", vendor.id).select("agreed_to_vendor_terms,agreed_to_food_safety,legal_signature_timestamp").single();
      if (error) throw error;
      return Response.json({
        completeness: {
          agreedToVendorTerms: updated.agreed_to_vendor_terms,
          agreedToFoodSafety: updated.agreed_to_food_safety,
          legalSignatureTimestamp: updated.legal_signature_timestamp,
        },
      });
    }
    if (input.action === "pause_orders") {
      if (!["active", "proxy_approved"].includes(vendor.status)) throw new HttpError(409, "Only an approved shop can pause or resume orders.");
      const { error } = await admin.from("vendors").update({ orders_paused: input.paused }).eq("id", vendor.id);
      if (error) throw error;
      if (!input.paused) await advanceVendorOrderQueue(vendor.id);
      return Response.json({ ordersPaused: input.paused });
    }
    if (input.open && !vendor.is_demo && !(
      vendor.agreed_to_vendor_terms
      && vendor.agreed_to_food_safety
      && vendor.legal_signature_timestamp
    )) {
      throw new HttpError(409, "Accept both legal agreements before opening your shop.");
    }
    if (input.open && !["active", "proxy_approved"].includes(vendor.status)) throw new HttpError(409, "Your shop must be approved before you can open.");
    if (input.open && vendor.status === "proxy_approved" && (
      !vendor.proxy_approved_at
      || Date.parse(vendor.proxy_approved_at) <= Date.now() - 7 * 24 * 60 * 60 * 1000
    )) {
      throw new HttpError(409, "Your temporary approval has ended. Your shop is paused while FreshMade reviews your account.");
    }
    if (input.open && vendor.compliance_documents_due_at && Date.parse(vendor.compliance_documents_due_at) <= Date.now()) {
      throw new HttpError(409, "Upload your ID, front-facing selfie, and proof of account before opening your shop.");
    }
    let update = admin.from("vendors").update({ is_checked_in: input.open, checked_in_at: input.open ? new Date().toISOString() : null }).eq("id", vendor.id);
    if (input.open) update = update.in("status", ["active", "proxy_approved"]);
    const { data: updated, error } = await update.select("id").maybeSingle();
    if (error?.message.includes("livestock_stock_update_required")) {
      throw new HttpError(409, "Update today's live chicken stock counts before opening your shop.");
    }
    if (error) throw error;
    if (!updated) throw new HttpError(409, input.open ? "Your shop must be approved before you can open." : "Your shop status could not be updated.");
    return Response.json({ open: input.open });
  } catch (error) { return toResponse(error); }
}
