import { Baloo_2, Varela_Round } from "next/font/google";
import { requireVendor } from "@/lib/auth";
import { VendorShare } from "@/components/vendor/vendor-share";
import { catalogImageUrl } from "@/lib/catalog-images";
import { getReviewStats } from "@/lib/reviews";
import { supabaseAdmin } from "@/lib/supabase/admin";
import "@/components/vendor/vendor-share-cards.css";

export const dynamic = "force-dynamic";

const displayFont = Baloo_2({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--share-baloo-2",
});
const bodyFont = Varela_Round({
  subsets: ["latin"],
  weight: "400",
  variable: "--share-varela-round",
});

async function loadVendorLogo(logoPath: string | null): Promise<string | null> {
  if (!logoPath) return null;
  try {
    const url = catalogImageUrl(
      logoPath,
      (path) => supabaseAdmin().storage.from("vendor-media").getPublicUrl(path).data.publicUrl,
    );
    if (!url) return null;
    if (url.startsWith("/")) return url;

    const imageUrl = new URL(url);
    const supabaseOrigin = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").origin;
    if (imageUrl.protocol !== "https:" || (imageUrl.origin !== supabaseOrigin && imageUrl.hostname !== "images.ctfassets.net")) {
      throw new Error("The vendor logo is not hosted on an approved image origin.");
    }

    const response = await fetch(imageUrl, { cache: "no-store" });
    if (!response.ok) throw new Error(`The vendor logo request failed with status ${response.status}.`);
    const mimeType = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
    if (!mimeType || !["image/png", "image/jpeg", "image/webp", "image/avif", "image/svg+xml"].includes(mimeType)) {
      throw new Error("The vendor logo has an unsupported image format.");
    }

    const image = Buffer.from(await response.arrayBuffer());
    if (image.byteLength > 5 * 1024 * 1024) throw new Error("The vendor logo is larger than 5 MB.");
    return `data:${mimeType};base64,${image.toString("base64")}`;
  } catch (error) {
    console.error("Could not load the vendor logo for share cards.", error);
    return null;
  }
}

export default async function VendorSharePage() {
  const { vendor } = await requireVendor();
  const appUrl = process.env.NEXT_PUBLIC_APP_URL;
  if (!appUrl) throw new Error("NEXT_PUBLIC_APP_URL is required to create vendor share cards.");
  const storeUrl = new URL(`/v/${vendor.slug}?ref=poster`, appUrl).toString();
  const [logoSrc, reviewStats] = await Promise.all([
    loadVendorLogo(vendor.logo_path),
    getReviewStats(supabaseAdmin(), "shop", vendor.id).catch((error: unknown) => {
      console.error("Could not load review stats for vendor share cards.", error);
      return null;
    }),
  ]);

  return <div className={`${displayFont.variable} ${bodyFont.variable}`}>
    <VendorShare
      slug={vendor.slug}
      businessName={vendor.business_name.trim()}
      storeUrl={storeUrl}
      logoSrc={logoSrc}
      ratingAverage={reviewStats?.averageRating ?? null}
      reviewCount={reviewStats?.reviewCount ?? null}
    />
  </div>;
}
