import "server-only";
import { randomUUID } from "node:crypto";
import { HttpError } from "@/lib/errors";
import { type PromotionBannerCampaign, type PromotionBannerGroupKey, type PromotionBannerMode, type PromotionBannerTemplateKey } from "@/lib/promotion-banner-templates";
import { supabaseAdmin } from "@/lib/supabase/admin";

export type PromotionBannerRow = {
  id: string;
  banner_mode: PromotionBannerMode;
  template_key: PromotionBannerTemplateKey;
  group_key: PromotionBannerGroupKey;
  eyebrow: string;
  title: string;
  description: string;
  cta_label: string;
  href: string;
  image_url: string | null;
  image_path: string | null;
  sort_order: number;
  is_active: boolean;
  starts_at: string;
  ends_at: string | null;
  created_at: string;
};

const IMAGE_BUCKET = "promotion-banners";
const MAX_IMAGE_SIZE = 5 * 1024 * 1024;
const IMAGE_EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

function hasExpectedImageSignature(buffer: Buffer, mimeType: string) {
  if (mimeType === "image/jpeg") return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (mimeType === "image/png") return buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (mimeType === "image/webp") return buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WEBP";
  return false;
}

export async function uploadPromotionBannerImage(campaignId: string, file: File) {
  const extension = IMAGE_EXTENSIONS[file.type];
  if (!extension) throw new HttpError(400, "Use a JPEG, PNG or WebP image.");
  if (file.size < 1 || file.size > MAX_IMAGE_SIZE) throw new HttpError(400, "Images must be 5 MB or smaller.");

  const buffer = Buffer.from(await file.arrayBuffer());
  if (!hasExpectedImageSignature(buffer, file.type)) throw new HttpError(400, "The image contents do not match the selected file type.");
  const path = `${campaignId}/${randomUUID()}.${extension}`;
  const { error } = await supabaseAdmin().storage.from(IMAGE_BUCKET).upload(path, buffer, {
    contentType: file.type,
    upsert: false,
  });
  if (error) throw error;
  return path;
}

export function promotionBannerImageUrl(row: PromotionBannerRow) {
  if (row.image_path) return supabaseAdmin().storage.from(IMAGE_BUCKET).getPublicUrl(row.image_path).data.publicUrl;
  return row.image_url ?? "";
}

export function serializePromotionBanner(row: PromotionBannerRow): PromotionBannerCampaign {
  return {
    id: row.id,
    bannerMode: row.banner_mode,
    templateKey: row.template_key,
    groupKey: row.group_key,
    eyebrow: row.eyebrow,
    title: row.title,
    description: row.description,
    ctaLabel: row.cta_label,
    href: row.href,
    imageUrl: promotionBannerImageUrl(row),
    sortOrder: row.sort_order,
    isActive: row.is_active,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    createdAt: row.created_at,
  };
}

export function campaignEndDate(kind: string, value: string) {
  if (kind === "indefinite") return null;
  if (kind !== "hours" && kind !== "days") throw new HttpError(400, "Choose an end time in hours, days or indefinite.");
  const amount = Number(value);
  if (!Number.isInteger(amount) || amount < 1 || amount > 8760) throw new HttpError(400, "Duration must be between 1 and 8,760 hours or days.");
  const multiplier = kind === "hours" ? 60 * 60 * 1000 : 24 * 60 * 60 * 1000;
  return new Date(Date.now() + amount * multiplier).toISOString();
}

export async function removePromotionBannerImage(path: string) {
  const { error } = await supabaseAdmin().storage.from(IMAGE_BUCKET).remove([path]);
  if (error) throw error;
}
