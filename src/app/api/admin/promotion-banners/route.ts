import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import {
  campaignEndDate,
  removePromotionBannerImage,
  serializePromotionBanner,
  type PromotionBannerRow,
  uploadPromotionBannerImage,
} from "@/lib/marketplace-promotion-banners";
import { isPromotionBannerTemplateKey, isSafePromotionBannerHref, PROMOTION_BANNER_TEMPLATES, type PromotionBannerTemplateKey } from "@/lib/promotion-banner-templates";
import { supabaseAdmin } from "@/lib/supabase/admin";

const BannerId = z.string().uuid();
const FormFields = z.object({
  templateKey: z.custom<PromotionBannerTemplateKey>(isPromotionBannerTemplateKey),
  bannerMode: z.enum(["template", "image"]),
  eyebrow: z.string().trim().min(1).max(100),
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().min(1).max(240),
  ctaLabel: z.string().trim().min(1).max(40),
  href: z.string().trim().min(1).max(500),
  durationKind: z.enum(["hours", "days", "indefinite", "keep"]),
  durationValue: z.string(),
});

function parseForm(form: FormData) {
  const fields = FormFields.parse({
    templateKey: form.get("templateKey"),
    bannerMode: form.get("bannerMode"),
    eyebrow: form.get("eyebrow"),
    title: form.get("title"),
    description: form.get("description"),
    ctaLabel: form.get("ctaLabel"),
    href: form.get("href"),
    durationKind: form.get("durationKind"),
    durationValue: form.get("durationValue") ?? "",
  });
  if (!isSafePromotionBannerHref(fields.href)) throw new HttpError(400, "Use a safe site path, page anchor or HTTP(S) link.");
  return fields;
}

export async function GET() {
  try {
    await requireRole("admin");
    const { data, error } = await supabaseAdmin().from("marketplace_promotion_banners")
      .select("id,banner_mode,template_key,group_key,eyebrow,title,description,cta_label,href,image_url,image_path,sort_order,is_active,starts_at,ends_at,created_at")
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true });
    if (error) throw error;
    return Response.json({ banners: (data ?? []).map((row) => serializePromotionBanner(row as PromotionBannerRow)) }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    return toResponse(error);
  }
}

export async function POST(request: Request) {
  let uploadedPath: string | null = null;
  try {
    const actor = await requireRole("admin");
    const form = await request.formData();
    const fields = parseForm(form);
    if (fields.durationKind === "keep") throw new HttpError(400, "Choose a campaign duration.");
    const template = PROMOTION_BANNER_TEMPLATES.find((item) => item.key === fields.templateKey);
    if (!template) throw new HttpError(400, "Choose one of the available banner templates.");

    const admin = supabaseAdmin();
    const { data: lastBanner, error: orderError } = await admin.from("marketplace_promotion_banners")
      .select("sort_order").order("sort_order", { ascending: false }).limit(1).maybeSingle();
    if (orderError) throw orderError;
    const endsAt = campaignEndDate(fields.durationKind, fields.durationValue);
    const id = randomUUID();
    const image = form.get("image");
    if (fields.bannerMode === "image" && !(image instanceof File && image.size > 0)) {
      throw new HttpError(400, "Upload a predesigned banner image for image-only mode.");
    }
    if (image instanceof File && image.size > 0) uploadedPath = await uploadPromotionBannerImage(id, image);

    const { data, error } = await admin.from("marketplace_promotion_banners").insert({
      id,
      banner_mode: fields.bannerMode,
      template_key: fields.templateKey,
      group_key: template.groupKey,
      eyebrow: fields.eyebrow,
      title: fields.title,
      description: fields.description,
      cta_label: fields.ctaLabel,
      href: fields.href,
      image_url: uploadedPath ? null : template.imageUrl,
      image_path: uploadedPath,
      sort_order: (lastBanner?.sort_order ?? -1) + 1,
      is_active: true,
      starts_at: new Date().toISOString(),
      ends_at: endsAt,
      created_by: actor.id,
    }).select("id,banner_mode,template_key,group_key,eyebrow,title,description,cta_label,href,image_url,image_path,sort_order,is_active,starts_at,ends_at,created_at").single();
    if (error) {
      if (uploadedPath) {
        try {
          await removePromotionBannerImage(uploadedPath);
        } catch (cleanupError) {
          throw new Error(`Could not save the banner, and its uploaded image could not be removed: ${cleanupError instanceof Error ? cleanupError.message : "unknown storage error"}`);
        }
      }
      throw error;
    }

    return Response.json({ banner: serializePromotionBanner(data as PromotionBannerRow) }, {
      status: 201,
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    return toResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    await requireRole("admin");
    const input = z.object({ order: z.array(BannerId).min(1).max(200) }).parse(await request.json());
    const { error } = await supabaseAdmin().rpc("reorder_marketplace_promotion_banners", { p_ids: input.order });
    if (error) throw error;
    return Response.json({ saved: true }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}
