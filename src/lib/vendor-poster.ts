import "server-only";
import QRCode from "qrcode";
import { demoVendorsEnabled } from "@/lib/env";
import { supabaseAdmin } from "@/lib/supabase/admin";

export async function renderVendorPoster(slug: string, format: "portrait" | "landscape") {
  const { data: vendor, error } = await supabaseAdmin().from("vendors")
    .select("business_name,slug,status,is_demo,categories(name,emoji)")
    .eq("slug", slug).maybeSingle();
  if (error) throw error;
  if (!vendor || !["active", "pending_review", "draft"].includes(vendor.status)) return null;
  if (vendor.is_demo && !demoVendorsEnabled()) return null;

  const base = process.env.NEXT_PUBLIC_APP_URL;
  if (!base) throw new Error("NEXT_PUBLIC_APP_URL is required to create a vendor poster.");
  const url = `${base}/v/${vendor.slug}?ref=poster`;
  const width = format === "landscape" ? 1200 : 1080;
  const height = format === "landscape" ? 630 : 1350;
  const qrBox = format === "landscape" ? 280 : 360;
  const qr = await QRCode.toString(url, {
    type: "svg",
    width: qrBox,
    margin: 1,
    errorCorrectionLevel: "M",
    color: { dark: "#14532D", light: "#FFFFFF" },
  });
  const category = Array.isArray(vendor.categories) ? vendor.categories[0] : vendor.categories;
  const escape = (value: string) => value.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;",
  })[char] ?? char);
  const name = escape(vendor.business_name);
  const categoryName = escape(category?.name ?? "Local food");
  const qrX = format === "landscape" ? 830 : 96;
  const qrY = format === "landscape" ? 150 : 870;
  const textY = format === "landscape" ? 270 : 390;
  const titleSize = name.length > 24 ? 56 : 76;
  const qrSvg = qr.replace("<svg ", `<svg x="${qrX}" y="${qrY}" `);
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
      <defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#14532D"/><stop offset="1" stop-color="#166534"/></linearGradient></defs>
      <rect width="100%" height="100%" fill="url(#bg)"/>
      <circle cx="${width - 100}" cy="100" r="290" fill="#ffffff" opacity=".06"/>
      <circle cx="70" cy="${height - 80}" r="260" fill="#F59E0B" opacity=".14"/>
      <text x="72" y="92" fill="#ffffff" font-family="system-ui, sans-serif" font-size="38" font-weight="800">FRESHAMADE</text>
      <text x="72" y="${textY - 86}" fill="#ffffff" opacity=".8" font-family="system-ui, sans-serif" font-size="30">Order from your local favourite</text>
      <text x="72" y="${textY}" fill="#ffffff" font-family="system-ui, sans-serif" font-size="${titleSize}" font-weight="800">${name.slice(0, 60)}</text>
      <text x="72" y="${textY + 60}" fill="#ffffff" font-family="system-ui, sans-serif" font-size="30">${categoryName} · Delivery or collection</text>
      <rect x="${qrX - 20}" y="${qrY - 20}" width="${qrBox + 40}" height="${qrBox + 40}" rx="30" fill="#ffffff"/>
      ${qrSvg}
      <text x="${format === "landscape" ? 72 : 540}" y="${format === "landscape" ? 430 : 1290}" text-anchor="${format === "landscape" ? "start" : "middle"}" fill="#ffffff" font-family="system-ui, sans-serif" font-size="28" font-weight="700">Scan to see the menu · ${escape(base.replace(/^https?:\/\//, ""))}</text>
    </svg>`,
    businessName: vendor.business_name,
    url,
    status: vendor.status,
  };
}
