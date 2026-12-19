import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import {
  DEFAULT_AD_CAMPAIGN_ACCENT_COLOR,
  adCampaignHeadlineMaxLength,
  adCampaignPriceFromRateCents,
} from "@/lib/ad-templates";
import { getPayments } from "@/lib/payments";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { vendorCanManageAdCampaigns } from "@/lib/vendor-menu-access";

const Campaign = z.object({
  placement: z.enum(["hero_carousel", "mid_banner", "thin_strip", "sponsored_listing", "featured_partner_spotlight"]),
  templateType: z.enum(["full_hero", "two_liner", "single_hook", "store_card"]),
  durationCode: z.enum(["24h", "48h", "72h", "7d"]),
  headline: z.string().trim().max(45).optional(),
  subtext: z.string().trim().max(65).optional(),
  ctaLabel: z.string().trim().min(1).max(30).default("Order Now"),
  imageUrl: z.string().url().max(1_000).optional(),
  accentColor: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, "Choose a valid six-digit hex colour.").default(DEFAULT_AD_CAMPAIGN_ACCENT_COLOR),
  targetType: z.enum(["store", "menu_item"]).default("store"),
  targetItemId: z.string().uuid().nullable().optional(),
  categorySlug: z.string().trim().max(80).nullable().optional(),
  paymentMethod: z.enum(["earnings_balance", "paystack", "manual_eft_cash"]),
}).superRefine((input, ctx) => {
  if (input.placement === "sponsored_listing" && input.templateType !== "store_card") {
    ctx.addIssue({ code: "custom", message: "Sponsored listings use the store card template." });
  }
  if (input.placement !== "sponsored_listing" && input.templateType === "store_card") {
    ctx.addIssue({ code: "custom", message: "Choose a banner template for this placement." });
  }
  if (input.headline && input.headline.length > adCampaignHeadlineMaxLength(input.placement)) {
    ctx.addIssue({
      code: "custom",
      path: ["headline"],
      message: `Headlines for this placement must be ${adCampaignHeadlineMaxLength(input.placement)} characters or fewer.`,
    });
  }
  if (input.targetType === "menu_item" && !input.targetItemId) {
    ctx.addIssue({ code: "custom", path: ["targetItemId"], message: "Choose a menu item." });
  }
});

export async function GET() {
  try {
    const { vendor } = await requireVendor();
    const admin = supabaseAdmin();
    if (!await vendorCanManageAdCampaigns(admin, vendor.id, vendor.category_id)) {
      throw new HttpError(403, "Ad campaigns are only available to vendors with a manual menu. Use Shop visibility instead.");
    }
    const [{ data: campaigns, error }, { data: wallet, error: walletError }, { data: placements, error: placementsError }] = await Promise.all([
      admin.from("ad_campaigns").select("*").eq("merchant_id", vendor.id).order("created_at", { ascending: false }).limit(100),
      admin.rpc("payout_summary", { p_user_id: vendor.owner_id, p_user_role: "vendor" }).single(),
      admin.from("campaign_placements").select("id,placement_type,anchor_section_id,anchor_position,max_advertisers,rotation_seconds,price_per_day_cents,is_enabled")
        .eq("booking_tab", "campaigns").eq("is_enabled", true),
    ]);
    if (error) throw error;
    if (walletError) throw walletError;
    if (placementsError) throw placementsError;
    const payoutSummary = wallet as { available_for_request: number };
    return Response.json({
      campaigns: campaigns ?? [],
      placements: placements ?? [],
      availableForRequest: payoutSummary.available_for_request,
    });
  } catch (error) {
    return toResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const { user, vendor } = await requireVendor();
    const admin = supabaseAdmin();
    if (!await vendorCanManageAdCampaigns(admin, vendor.id, vendor.category_id)) {
      throw new HttpError(403, "Ad campaigns are only available to vendors with a manual menu. Use Shop visibility instead.");
    }
    const input = Campaign.parse(await request.json());
    const { data: placement, error: placementError } = await admin.from("campaign_placements")
      .select("price_per_day_cents,is_enabled")
      .eq("booking_tab", "campaigns")
      .eq("placement_type", input.placement)
      .eq("is_enabled", true)
      .maybeSingle();
    if (placementError) throw placementError;
    if (!placement || placement.price_per_day_cents <= 0) throw new HttpError(409, "This campaign placement is not available.");
    const price = adCampaignPriceFromRateCents(placement.price_per_day_cents, input.durationCode);
    if (input.targetItemId) {
      const { data: item, error } = await admin.from("products").select("id")
        .eq("id", input.targetItemId).eq("vendor_id", vendor.id).is("deleted_at", null).maybeSingle();
      if (error) throw error;
      if (!item) throw new HttpError(400, "Choose a menu item from your own menu.");
    }

    if (input.paymentMethod === "earnings_balance") {
      const { data, error } = await admin.rpc("purchase_ad_with_earnings", {
        p_merchant: vendor.id,
        p_placement: input.placement,
        p_template_type: input.templateType,
        p_duration_code: input.durationCode,
        p_headline: input.headline ?? null,
        p_subtext: input.subtext ?? null,
        p_cta_label: input.ctaLabel,
        p_image_url: input.imageUrl ?? null,
        p_accent_color: input.accentColor,
        p_target_type: input.targetType,
        p_target_item_id: input.targetItemId ?? null,
        p_category_slug: input.categorySlug ?? null,
      });
      if (error) {
        if (error.message === "insufficient_available_earnings") throw new HttpError(409, "Your available earnings balance is too low.");
        throw error;
      }
      return Response.json({ campaign: data });
    }

    if (input.paymentMethod === "paystack" && !user.email) {
      throw new HttpError(400, "Add an email address before paying for an ad campaign.");
    }

    const reference = randomUUID();
    const { data: campaign, error } = await admin.from("ad_campaigns").insert({
      merchant_id: vendor.id,
      placement: input.placement,
      template_type: input.templateType,
      duration_code: input.durationCode,
      duration_hours: { "24h": 24, "48h": 48, "72h": 72, "7d": 168 }[input.durationCode],
      price,
      headline: input.headline ?? null,
      subtext: input.subtext ?? null,
      cta_label: input.ctaLabel,
      image_url: input.imageUrl ?? null,
      accent_color: input.accentColor,
      target_type: input.targetType,
      target_item_id: input.targetItemId ?? null,
      category_slug: input.categorySlug ?? null,
      payment_method: input.paymentMethod,
      payment_status: "unpaid",
      paystack_reference: input.paymentMethod === "paystack" ? reference : null,
      status: "pending_payment",
    }).select("*").single();
    if (error) throw error;

    if (input.paymentMethod === "manual_eft_cash") {
      return Response.json({ campaign });
    }
    let checkout: Awaited<ReturnType<ReturnType<typeof getPayments>["createCheckout"]>>;
    try {
      const provider = getPayments();
      const url = new URL(request.url);
      checkout = await provider.createCheckout({
        groupId: reference,
        reference,
        amountCents: Math.round(price * 100),
        paymentMethod: "card",
        paymentOption: "pay_online",
        customer: {
          name: user.user_metadata?.full_name ?? vendor.business_name,
          ...(vendor.whatsapp_e164 ? { phone: vendor.whatsapp_e164 } : {}),
          email: user.email!,
        },
        metadata: { kind: "ad_campaign", campaignId: campaign.id, merchantId: vendor.id },
        returnUrl: new URL("/vendor/promotions?adPayment=verify&reference=" + reference, url.origin).toString(),
        cancelUrl: new URL("/vendor/promotions?adPayment=cancelled", url.origin).toString(),
        notifyUrl: new URL("/api/webhooks/payments", url.origin).toString(),
      });
    } catch (reason) {
      const { error: cleanupError } = await admin.from("ad_campaigns").update({
        status: "rejected",
        rejection_reason: "Payment checkout could not be started.",
      }).eq("id", campaign.id).eq("payment_status", "unpaid").eq("status", "pending_payment");
      if (cleanupError) throw cleanupError;
      throw reason;
    }
    return Response.json({ campaign, redirectUrl: checkout.redirectUrl });
  } catch (error) {
    return toResponse(error);
  }
}
