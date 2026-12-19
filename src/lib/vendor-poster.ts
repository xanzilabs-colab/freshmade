import "server-only";
import QRCode from "qrcode";
import { demoVendorsEnabled } from "@/lib/env";
import { supabaseAdmin } from "@/lib/supabase/admin";

export async function renderVendorPoster(slug: string, format: "portrait" | "landscape") {
  const { data: vendor, error } = await supabaseAdmin().from("vendors")
    .select("business_name,slug,status,is_demo,categories!vendors_category_id_fkey(name,emoji)")
    .eq("slug", slug).maybeSingle();
  if (error) throw error;
  if (!vendor || !["active", "proxy_approved", "pending_review", "draft"].includes(vendor.status)) return null;
  if (vendor.is_demo && !demoVendorsEnabled()) return null;
  const businessName = typeof vendor.business_name === "string" ? vendor.business_name.trim() : "";
  if (!businessName) throw new Error("Vendor business name is required to create a poster.");

  const base = process.env.NEXT_PUBLIC_APP_URL;
  if (!base) throw new Error("NEXT_PUBLIC_APP_URL is required to create a vendor poster.");
  const url = `${base}/v/${vendor.slug}?ref=poster`;
  const isLandscape = format === "landscape";
  const width = isLandscape ? 1200 : 1080;
  const height = isLandscape ? 630 : 1350;
  const qrBox = isLandscape ? 260 : 320;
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
  const categoryName = escape(category?.name ?? "Local food");
  const maxLineLength = isLandscape ? 19 : 23;
  const titleLines = businessName.split(/\s+/).reduce<string[]>((lines, word) => {
    const previous = lines[lines.length - 1];
    if (previous && `${previous} ${word}`.length <= maxLineLength) {
      lines[lines.length - 1] = `${previous} ${word}`;
    } else {
      lines.push(word);
    }
    return lines;
  }, []);
  const visibleTitleLines = titleLines.slice(0, 3);
  if (titleLines.length > 3) {
    visibleTitleLines[2] = `${visibleTitleLines[2].slice(0, maxLineLength - 1)}…`;
  }
  const titleSize = isLandscape ? [58, 52, 46][visibleTitleLines.length - 1] : [72, 62, 52][visibleTitleLines.length - 1];
  const lineHeight = isLandscape ? 58 : 70;
  const textX = 72;
  const textY = isLandscape ? 276 : 486;
  const detailsY = textY + lineHeight * visibleTitleLines.length + 30;
  const chipY = detailsY + 36;
  const qrX = isLandscape ? 856 : 380;
  const qrY = isLandscape ? 158 : 844;
  const chipWidth = Math.min(isLandscape ? 250 : 390, Math.max(128, categoryName.length * 14 + 40));
  const titleText = visibleTitleLines.map((line, index) =>
    `<tspan x="${textX}" dy="${index ? lineHeight : 0}">${escape(line)}</tspan>`,
  ).join("");
  const qrSvg = qr.replace("<svg ", `<svg x="${qrX}" y="${qrY}" `);
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
      <rect width="100%" height="100%" fill="#FFF4DC"/>
      <rect x="28" y="28" width="${width - 56}" height="${isLandscape ? 150 : 290}" rx="38" fill="#2D6762"/>
      <circle cx="${width - 86}" cy="62" r="${isLandscape ? 92 : 176}" fill="#92DCCF" opacity=".3"/>
      <circle cx="${isLandscape ? 980 : 970}" cy="${isLandscape ? 96 : 230}" r="48" fill="#FFC149" opacity=".28"/>
      <rect x="66" y="54" width="58" height="58" rx="17" fill="#FFC149"/>
      <path d="M15.5 19.5C15.2 11.6 19.1 5.7 27.5 4c-.6 8.2-3.8 14.6-12 15.5Z" transform="translate(78 61) scale(1.55)" fill="#2D6762"/>
      <path d="M15.2 19.5c.6-6-1.6-10.5-6.9-13.5.1 6.1 1.8 11.5 6.9 13.5Z" transform="translate(78 61) scale(1.55)" fill="#fff"/>
      <path d="M15.3 20.8c.1-7.3 2.4-12.6 6.8-17.4" transform="translate(78 61) scale(1.55)" fill="none" stroke="#fff" stroke-linecap="round" stroke-width="1.2"/>
      <text x="142" y="91" fill="#ffffff" font-family="system-ui, sans-serif" font-size="${isLandscape ? 34 : 38}" font-weight="800">Fetcha</text>
      <text x="144" y="119" fill="#92DCCF" font-family="system-ui, sans-serif" font-size="14" font-weight="700" letter-spacing="2">LOCAL FOOD, MADE CLOSE</text>
      <text x="${textX}" y="${textY - 40}" fill="#2D6762" font-family="system-ui, sans-serif" font-size="17" font-weight="800" letter-spacing="2">YOUR NEIGHBOURHOOD FAVOURITE</text>
      <text x="${textX}" y="${textY}" fill="#0d2423" font-family="system-ui, sans-serif" font-size="${titleSize}" font-weight="800">${titleText}</text>
      <text x="${textX}" y="${detailsY}" fill="#536968" font-family="system-ui, sans-serif" font-size="${isLandscape ? 21 : 24}" font-weight="600">Good food, made with care and found close to home.</text>
      <rect x="${textX}" y="${chipY}" width="${chipWidth}" height="44" rx="22" fill="#92DCCF"/>
      <text x="${textX + chipWidth / 2}" y="${chipY + 29}" text-anchor="middle" fill="#2D6762" font-family="system-ui, sans-serif" font-size="17" font-weight="800">${categoryName}</text>
      <rect x="${textX + chipWidth + 12}" y="${chipY}" width="150" height="44" rx="22" fill="#fff3d1"/>
      <text x="${textX + chipWidth + 87}" y="${chipY + 29}" text-anchor="middle" fill="#4a3200" font-family="system-ui, sans-serif" font-size="16" font-weight="800">MADE LOCAL</text>
      <rect x="${qrX - 28}" y="${qrY - 28}" width="${qrBox + 56}" height="${isLandscape ? 380 : 446}" rx="30" fill="#ffffff" stroke="#e9e6da" stroke-width="2"/>
      ${qrSvg}
      <text x="${qrX + qrBox / 2}" y="${qrY + qrBox + (isLandscape ? 36 : 42)}" text-anchor="middle" fill="#0d2423" font-family="system-ui, sans-serif" font-size="${isLandscape ? 20 : 23}" font-weight="800">SCAN TO OPEN THE MENU</text>
      <text x="${qrX + qrBox / 2}" y="${qrY + qrBox + (isLandscape ? 65 : 76)}" text-anchor="middle" fill="#536968" font-family="system-ui, sans-serif" font-size="${isLandscape ? 14 : 16}">Order on Fetcha</text>
      <text x="${isLandscape ? 72 : width / 2}" y="${isLandscape ? 594 : 1320}" text-anchor="${isLandscape ? "start" : "middle"}" fill="#536968" font-family="system-ui, sans-serif" font-size="16" font-weight="600">${escape(base.replace(/^https?:\/\//, ""))} · ${categoryName} · Fetcha</text>
    </svg>`,
    qrSvg: qr,
    businessName,
    url,
    status: vendor.status,
  };
}
