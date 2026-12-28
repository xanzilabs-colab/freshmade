import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import QRCode from "qrcode";
import sharp from "sharp";
import { demoVendorsEnabled } from "@/lib/env";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const VENDOR_SHARE_CARD_IDS = [
  "spot-split",
  "spot-burger",
  "spot-kota",
  "fork-dark",
  "fork-light",
  "house-teal",
  "house-dark",
] as const;

export type VendorShareCardId = (typeof VENDOR_SHARE_CARD_IDS)[number];
export type VendorShareImageFormat = "r34" | "r916";

const CARD_ART: Record<VendorShareCardId, { photo: string; accent: string; background: string; foreground: string }> = {
  "spot-split": { photo: "grilled-chicken.webp", accent: "#FFC149", background: "#111111", foreground: "#FFFFFF" },
  "spot-burger": { photo: "burger.webp", accent: "#006060", background: "#F7F1E6", foreground: "#0F2D2D" },
  "spot-kota": { photo: "kota.webp", accent: "#006060", background: "#F7F1E6", foreground: "#0F2D2D" },
  "fork-dark": { photo: "kota-cola.webp", accent: "#A7E6E1", background: "#111111", foreground: "#FFFFFF" },
  "fork-light": { photo: "kota.webp", accent: "#FFC149", background: "#F7F1E6", foreground: "#0F2D2D" },
  "house-teal": { photo: "malana.webp", accent: "#FFC149", background: "#006060", foreground: "#FFFFFF" },
  "house-dark": { photo: "kota-fries.webp", accent: "#A7E6E1", background: "#111111", foreground: "#FFFFFF" },
};

const ASSET_DIR = join(process.cwd(), "public", "assets", "share-cards-assets");

function escapeXml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&apos;",
  })[char] ?? char);
}

function titleLines(name: string, limit: number) {
  const words = name.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  for (const word of words) {
    const last = lines.length - 1;
    if (last >= 0 && `${lines[last]} ${word}`.length <= limit) lines[last] = `${lines[last]} ${word}`;
    else lines.push(word);
  }
  if (lines.length > 3) {
    lines.length = 3;
    lines[2] = `${lines[2].slice(0, limit - 1)}…`;
  }
  return lines.length ? lines : ["Your shop"];
}

function svgText(text: string, x: number, y: number, size: number, fill: string, weight = 700, anchor = "start") {
  return `<text x="${x}" y="${y}" fill="${fill}" font-family="Arial, sans-serif" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}">${escapeXml(text)}</text>`;
}

export async function renderVendorShareImage(
  slug: string,
  cardId: VendorShareCardId,
  format: VendorShareImageFormat,
) {
  const { data: vendor, error } = await supabaseAdmin().from("vendors")
    .select("business_name,slug,status,is_demo")
    .eq("slug", slug).maybeSingle();
  if (error) throw error;
  if (!vendor || !["active", "proxy_approved", "pending_review", "draft"].includes(vendor.status)) return null;
  if (vendor.is_demo && !demoVendorsEnabled()) return null;

  const appUrl = process.env.NEXT_PUBLIC_APP_URL;
  if (!appUrl) throw new Error("NEXT_PUBLIC_APP_URL is required to create vendor share cards.");
  const width = 1080;
  const height = format === "r34" ? 1440 : 1920;
  const art = CARD_ART[cardId];
  const [photo, logo, qr] = await Promise.all([
    readFile(join(ASSET_DIR, art.photo)),
    readFile(join(ASSET_DIR, "logo-white.png")),
    QRCode.toBuffer(new URL(`/v/${vendor.slug}?ref=poster`, appUrl).toString(), {
      type: "png",
      width: 300,
      margin: 1,
      errorCorrectionLevel: "Q",
    }),
  ]);
  const photoUrl = `data:image/webp;base64,${photo.toString("base64")}`;
  const logoUrl = `data:image/png;base64,${logo.toString("base64")}`;
  const qrUrl = `data:image/png;base64,${qr.toString("base64")}`;
  const name = titleLines(vendor.business_name.trim(), format === "r34" ? 22 : 24);
  const fontSize = name.length > 2 ? 72 : name.length > 1 ? 88 : 100;
  const nameTop = format === "r34" ? 650 : 820;
  const nameMarkup = name.map((line, index) =>
    svgText(line, width / 2, nameTop + index * (fontSize + 12), fontSize, art.foreground, 800, "middle"),
  ).join("");
  const qrSize = format === "r34" ? 300 : 360;
  const qrTop = format === "r34" ? 900 : 1160;
  const photoHeight = Math.round(height * (cardId === "fork-light" ? 0.48 : 0.66));
  const split = cardId === "fork-light";
  const topPhoto = split
    ? `<image href="${photoUrl}" x="0" y="0" width="${width}" height="${photoHeight}" preserveAspectRatio="xMidYMid slice"/>`
    : `<image href="${photoUrl}" x="0" y="0" width="${width}" height="${height}" preserveAspectRatio="xMidYMid slice"/>`;
  const overlay = split
    ? `<rect x="0" y="0" width="${width}" height="${photoHeight}" fill="#000000" opacity=".16"/><rect x="0" y="${photoHeight - 80}" width="${width}" height="100" fill="${art.background}" transform="rotate(-4 ${width / 2} ${photoHeight})"/>`
    : `<rect x="0" y="0" width="${width}" height="${height}" fill="${art.background}" opacity=".57"/><path d="M0 ${height * 0.58} Q${width * 0.52} ${height * 0.48} ${width} ${height * 0.6} V${height} H0Z" fill="${art.background}" opacity=".93"/>`;
  const lowerPanel = split
    ? `<rect x="0" y="${photoHeight}" width="${width}" height="${height - photoHeight}" fill="${art.background}"/>`
    : "";
  const qrMarkup = `<rect x="${(width - qrSize - 44) / 2}" y="${qrTop - 22}" width="${qrSize + 44}" height="${qrSize + 112}" rx="28" fill="#ffffff"/><image href="${qrUrl}" x="${(width - qrSize) / 2}" y="${qrTop}" width="${qrSize}" height="${qrSize}"/>`;
  const storeUrl = new URL(`/v/${vendor.slug}`, appUrl).hostname;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <rect width="100%" height="100%" fill="${art.background}"/>
    ${topPhoto}${lowerPanel}${overlay}
    <rect x="64" y="62" width="104" height="104" rx="26" fill="${art.accent}"/>
    <image href="${logoUrl}" x="76" y="88" width="80" height="40" preserveAspectRatio="xMidYMid meet"/>
    ${svgText("SHARE MY SHOP", width - 68, 128, 28, art.foreground, 700, "end")}
    ${svgText("ORDER ON FETCHA", width / 2, nameTop - 54, 28, art.accent, 700, "middle")}
    ${nameMarkup}
    ${svgText("Good food, found close to home.", width / 2, nameTop + name.length * (fontSize + 12) + 52, 34, art.foreground, 500, "middle")}
    ${qrMarkup}
    ${svgText("SCAN TO OPEN OUR SHOP", width / 2, qrTop + qrSize + 58, 24, "#0F2D2D", 700, "middle")}
    ${svgText(storeUrl, width / 2, height - 76, 24, art.foreground, 600, "middle")}
  </svg>`;
  const png = await sharp(Buffer.from(svg)).png().toBuffer();
  return { png, businessName: vendor.business_name, status: vendor.status };
}
