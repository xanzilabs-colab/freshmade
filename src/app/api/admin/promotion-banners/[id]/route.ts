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

type RouteContext = { params: Promise<{ id: string }> };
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

export async function PATCH(request: Request, context: RouteContext) {
  let uploadedPath: string | null = null;
  try {
    await requireRole("admin");
    const id = BannerId.parse((await context.params).id);
    const admin = supabaseAdmin();
    const contentType = request.headers.get("content-type") ?? "";
    if (!contentType.includes("multipart/form-data")) {
      const input = z.object({ isActive: z.boolean() }).parse(await request.json());
      const { data, error } = await admin.from("marketplace_promotion_banners")
        .update({ is_active: input.isActive, updated_at: new Date().toISOString() })
        .eq("id", id)
        .select("id,banner_mode,template_key,group_key,eyebrow,title,description,cta_label,href,image_url,image_path,sort_order,is_active,starts_at,ends_at,created_at")
        .single();
      if (error) throw error;
      return Response.json({ banner: serializePromotionBanner(data as PromotionBannerRow) }, {
        headers: { "Cache-Control": "private, no-store" },
      });
    }

    const form = await request.formData();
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
    const template = PROMOTION_BANNER_TEMPLATES.find((item) => item.key === fields.templateKey);
    if (!template) throw new HttpError(400, "Choose one of the available banner templates.");

    const { data: current, error: currentError } = await admin.from("marketplace_promotion_banners")
      .select("id,image_path")
      .eq("id", id)
      .single();
    if (currentError) throw currentError;

    const endsAt = fields.durationKind === "keep"
      ? undefined
      : campaignEndDate(fields.durationKind, fields.durationValue);
    const image = form.get("image");
    if (fields.bannerMode === "image" && !(image instanceof File && image.size > 0) && !current.image_path) {
      throw new HttpError(400, "Upload a predesigned banner image for image-only mode.");
    }
    if (image instanceof File && image.size > 0) uploadedPath = await uploadPromotionBannerImage(id, image);

    const update: Record<string, string | null> = {
      banner_mode: fields.bannerMode,
      template_key: fields.templateKey,
      group_key: template.groupKey,
      eyebrow: fields.eyebrow,
      title: fields.title,
      description: fields.description,
      cta_label: fields.ctaLabel,
      href: fields.href,
      updated_at: new Date().toISOString(),
    };
    if (uploadedPath) {
      update.image_path = uploadedPath;
      update.image_url = null;
    }
    if (fields.durationKind !== "keep") {
      update.ends_at = endsAt ?? null;
    }

    const { data, error } = await admin.from("marketplace_promotion_banners")
      .update(update)
      .eq("id", id)
      .select("id,banner_mode,template_key,group_key,eyebrow,title,description,cta_label,href,image_url,image_path,sort_order,is_active,starts_at,ends_at,created_at")
      .single();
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

    let warning: string | null = null;
    if (uploadedPath && current.image_path) {
      try {
        await removePromotionBannerImage(current.image_path);
      } catch {
        warning = "Banner saved, but the previous image could not be removed from storage.";
      }
    }
    return Response.json({ banner: serializePromotionBanner(data as PromotionBannerRow), warning }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    return toResponse(error);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    await requireRole("admin");
    const id = BannerId.parse((await context.params).id);
    const admin = supabaseAdmin();
    const { data: current, error: currentError } = await admin.from("marketplace_promotion_banners")
      .select("id,image_path")
      .eq("id", id)
      .single();
    if (currentError) throw currentError;

    let imageBackup: Buffer | null = null;
    let imageContentType = "image/jpeg";
    if (current.image_path) {
      const bucket = admin.storage.from("promotion-banners");
      const { data: image, error: downloadError } = await bucket.download(current.image_path);
      if (downloadError) throw downloadError;
      imageBackup = Buffer.from(await image.arrayBuffer());
      imageContentType = image.type || imageContentType;
      const { error: removeError } = await bucket.remove([current.image_path]);
      if (removeError) throw removeError;
    }

    const { error } = await admin.from("marketplace_promotion_banners").delete().eq("id", id);
    if (error) {
      if (current.image_path && imageBackup) {
        const { error: restoreError } = await admin.storage.from("promotion-banners").upload(current.image_path, imageBackup, {
          contentType: imageContentType,
          upsert: false,
        });
        if (restoreError) throw new Error(`Could not delete the banner, and its image could not be restored: ${restoreError.message}`);
      }
      throw error;
    }
    return Response.json({ deleted: true }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}
