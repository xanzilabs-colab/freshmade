import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { z } from "zod";
import { vendorOrderLoad } from "@/lib/vendor-order-load";
import { advanceVendorOrderQueue } from "@/lib/notify";
import { randomUUID } from "node:crypto";
import { vendorLegalDocumentHashes } from "@/lib/vendor-legal-acceptance";
import { validateVendorPrivateDocument } from "@/lib/vendor-private-documents";
import { canManageLivestockMenu, canManageManualMenu, requiresDailyStockTracking } from "@/lib/vendor-menu-policy";
import { vendorCategorySlugs } from "@/lib/vendor-menu-access";
import { isDailyStockConfirmationCurrent } from "@/lib/daily-stock";
import { livestockListingSchemaInstalled } from "@/lib/livestock-server";
import { onlyPayShapEnabled } from "@/lib/env";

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
    const categorySlugs = await vendorCategorySlugs(admin, vendor.id, vendor.category_id);
    const manualMenuAllowed = canManageManualMenu(categorySlugs);
    const livestockMenuAllowed = canManageLivestockMenu(categorySlugs);
    const requiresDailyStock = requiresDailyStockTracking(categorySlugs, vendor.department);
    const livestockListingsReady = livestockMenuAllowed ? await livestockListingSchemaInstalled(admin) : false;
    let itemsQuery = admin.from("products").select("id,product_images!inner(id)", { count: "exact", head: true })
      .eq("vendor_id", vendor.id).is("deleted_at", null);
    if (livestockMenuAllowed && !manualMenuAllowed && livestockListingsReady) {
      itemsQuery = itemsQuery.not("livestock_category_id", "is", null).eq("is_available", true);
    }
    const [{ count: items, error: itemsError }, { count: catalogueItems, error: catalogueItemsError }, { count: hours, error: hoursError }, { data: pin, error: pinError }, { data: wallet, error: walletError }, { data: orders, error: ordersError }, { data: activeOrders, error: activeOrdersError }] = await Promise.all([
      itemsQuery,
      admin.from("products").select("id", { count: "exact", head: true }).eq("vendor_id", vendor.id).is("deleted_at", null).eq("is_available", true).not("catalogue_product_id", "is", null),
      admin.from("vendor_hours").select("id", { count: "exact", head: true }).eq("vendor_id", vendor.id),
      admin.from("vendor_private").select("location_confirmed_at,bank_name,account_type,account_holder,account_number_enc,branch_code,id_doc_path,selfie_path,bank_proof_path").eq("vendor_id", vendor.id).maybeSingle(),
      admin.rpc("vendor_wallet", { p_vendor: vendor.id }).single(),
      admin.from("orders").select("id,status,total_cents").eq("vendor_id", vendor.id).gte("created_at", new Date(new Date().setHours(0, 0, 0, 0)).toISOString()),
      admin.from("orders").select("id").eq("vendor_id", vendor.id).in("status", ["pending_payment", "confirmed", "awaiting_vendor", "preparing"]),
    ]);
    const queryError = itemsError ?? catalogueItemsError ?? hoursError ?? pinError ?? walletError ?? ordersError ?? activeOrdersError;
    if (queryError) throw queryError;
    let legalAcceptanceSelfieCapturedAt: string | null = null;
    if (vendor.legal_signature_timestamp) {
      const { data: acceptance, error: acceptanceError } = await admin.from("vendor_legal_acceptances")
        .select("selfie_captured_at,vendor_terms_sha256,food_safety_sha256")
        .eq("vendor_id", vendor.id)
        .eq("accepted_at", vendor.legal_signature_timestamp)
        .limit(1)
        .maybeSingle();
      if (acceptanceError) throw acceptanceError;
      const currentHashes = vendorLegalDocumentHashes();
      if (acceptance?.vendor_terms_sha256 === currentHashes.vendorTerms && acceptance.food_safety_sha256 === currentHashes.foodSafety) {
        legalAcceptanceSelfieCapturedAt = acceptance.selfie_captured_at;
      }
    }
    const onlyPayShap = onlyPayShapEnabled();
    const bank = onlyPayShap
      ? true
      : Boolean(pin?.bank_name && pin.account_type && pin.account_holder && pin.account_number_enc && pin.branch_code);
    const bankProof = onlyPayShap ? true : Boolean(pin?.bank_proof_path);
    return Response.json({
      vendor,
      dailyStockStatus: {
        requiresDailyStock,
        stockConfirmedForCurrentCycle: requiresDailyStock
          ? isDailyStockConfirmationCurrent(vendor.last_stock_update_timestamp)
          : false,
      },
      completeness: {
        items: manualMenuAllowed ? (items ?? 0) > 0
          : livestockMenuAllowed ? livestockListingsReady && (items ?? 0) > 0
            : (catalogueItems ?? 0) > 0,
        canManageManualMenu: manualMenuAllowed,
        canManageLivestockMenu: livestockMenuAllowed,
        hours: (hours ?? 0) > 0,
        location: Boolean(pin?.location_confirmed_at),
        bank,
        onlyPayShap,
        idDocument: Boolean(pin?.id_doc_path),
        selfie: Boolean(pin?.selfie_path),
        bankProof,
        complianceDueAt: vendor.compliance_documents_due_at ?? null,
        agreedToVendorTerms: Boolean(vendor.agreed_to_vendor_terms),
        agreedToFoodSafety: Boolean(vendor.agreed_to_food_safety),
        legalSignatureTimestamp: vendor.legal_signature_timestamp ?? null,
        legalAcceptanceSelfieCapturedAt,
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
    const contentLength = Number(request.headers.get("content-length"));
    if (Number.isFinite(contentLength) && contentLength > 6 * 1024 * 1024) {
      throw new HttpError(413, "The selfie upload is too large.");
    }
    const isMultipart = request.headers.get("content-type")?.includes("multipart/form-data") ?? false;
    const formData = isMultipart ? await request.formData() : null;
    const input = Action.parse(formData
      ? {
          action: formData.get("action"),
          agreedToVendorTerms: formData.get("agreedToVendorTerms") === "true",
          agreedToFoodSafety: formData.get("agreedToFoodSafety") === "true",
        }
      : await request.json());
    const admin = supabaseAdmin();
    if (input.action === "submit") {
      const onlyPayShap = onlyPayShapEnabled();
      const { error } = await admin.rpc(
        onlyPayShap ? "submit_vendor_for_review_payshap" : "submit_vendor_for_review",
        { p_vendor: vendor.id, p_actor: user.id },
      );
      if (error?.message.includes("vendor_legal_agreements_required")) throw new HttpError(409, "Accept both legal agreements before submitting your shop for review.");
      if (error?.message.includes("vendor_legal_selfie_required")) throw new HttpError(409, "Capture a selfie with your legal agreements before submitting your shop for review.");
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
      if (input.agreedToVendorTerms && input.agreedToFoodSafety) {
        if (formData?.get("selfieConsent") !== "true") {
          throw new HttpError(400, "Consent to the selfie capture before continuing.");
        }
        const selfie = formData?.get("selfie");
        if (!(selfie instanceof File)) throw new HttpError(400, "Capture a selfie to record your agreements.");
        if (selfie.size < 1 || selfie.size > 5 * 1024 * 1024) throw new HttpError(400, "The selfie must be smaller than 5 MB.");
        const selfieBuffer = Buffer.from(await selfie.arrayBuffer());
        const extension = validateVendorPrivateDocument("selfie", selfieBuffer, selfie.type);
        const documentHashes = vendorLegalDocumentHashes();
        const submittedTermsHash = formData?.get("vendorTermsSha256");
        const submittedSafetyHash = formData?.get("foodSafetySha256");
        if (submittedTermsHash !== documentHashes.vendorTerms || submittedSafetyHash !== documentHashes.foodSafety) {
          throw new HttpError(409, "The legal documents changed. Reload the page and review the current versions before accepting.");
        }
        const selfiePath = `${vendor.id}/legal-acceptance/${randomUUID()}.${extension}`;
        const { error: uploadError } = await admin.storage.from("vendor-private").upload(selfiePath, selfieBuffer, {
          contentType: selfie.type,
          upsert: false,
        });
        if (uploadError) throw uploadError;

        const { data: accepted, error: acceptanceError } = await admin.rpc("record_vendor_legal_acceptance", {
          p_vendor: vendor.id,
          p_actor: user.id,
          p_vendor_terms_sha256: documentHashes.vendorTerms,
          p_food_safety_sha256: documentHashes.foodSafety,
          p_selfie_path: selfiePath,
        });
        if (acceptanceError) {
          const { error: cleanupError } = await admin.storage.from("vendor-private").remove([selfiePath]);
          if (cleanupError) console.error("Could not remove an unreferenced vendor legal selfie.", cleanupError);
          if (acceptanceError.message.includes("vendor_legal_acceptance_not_allowed")) {
            throw new HttpError(409, "Legal agreements cannot be updated for this shop status.");
          }
          throw acceptanceError;
        }
        const timestamps = accepted as { acceptedAt?: string; selfieCapturedAt?: string } | null;
        if (!timestamps?.acceptedAt || !timestamps.selfieCapturedAt) {
          throw new Error("The legal acceptance record returned incomplete timestamps.");
        }
        return Response.json({
          completeness: {
            agreedToVendorTerms: true,
            agreedToFoodSafety: true,
            legalSignatureTimestamp: timestamps.acceptedAt,
            legalAcceptanceSelfieCapturedAt: timestamps.selfieCapturedAt,
          },
        });
      }
      const { data: updated, error } = await admin.from("vendors").update({
        agreed_to_vendor_terms: input.agreedToVendorTerms,
        agreed_to_food_safety: input.agreedToFoodSafety,
        legal_signature_timestamp: null,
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
          legalAcceptanceSelfieCapturedAt: null,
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
    if (input.open && !vendor.is_store_active) throw new HttpError(409, "Renew your subscription before opening your shop.");
    if (input.open && vendor.status === "proxy_approved" && (
      !vendor.proxy_approved_at
      || Date.parse(vendor.proxy_approved_at) <= Date.now() - 7 * 24 * 60 * 60 * 1000
    )) {
      throw new HttpError(409, "Your temporary approval has ended. Your shop is paused while Fetcha reviews your account.");
    }
    if (input.open && vendor.compliance_documents_due_at && Date.parse(vendor.compliance_documents_due_at) <= Date.now()) {
      throw new HttpError(409, "Upload your ID, front-facing selfie, and proof of account before opening your shop.");
    }
    let update = admin.from("vendors").update({ is_checked_in: input.open, checked_in_at: input.open ? new Date().toISOString() : null }).eq("id", vendor.id);
    if (input.open) update = update.in("status", ["active", "proxy_approved"]);
    const { data: updated, error } = await update.select("id").maybeSingle();
    if (error?.message.includes("daily_stock_update_required")) {
      throw new HttpError(409, "Update today's stock counts for every menu item before opening your shop.");
    }
    if (error?.message.includes("livestock_stock_update_required")) {
      throw new HttpError(409, "Update today's live chicken stock counts before opening your shop.");
    }
    if (error) throw error;
    if (!updated) throw new HttpError(409, input.open ? "Your shop must be approved before you can open." : "Your shop status could not be updated.");
    return Response.json({ open: input.open });
  } catch (error) { return toResponse(error); }
}
