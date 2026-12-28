import { z } from "zod";
import { toResponse } from "@/lib/errors";
import { renderVendorShareImage, VENDOR_SHARE_CARD_IDS } from "@/lib/vendor-share-image";

const cardSchema = z.enum(VENDOR_SHARE_CARD_IDS);
const formatSchema = z.enum(["r34", "r916"]);

export async function GET(request: Request, context: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await context.params;
    const url = new URL(request.url);
    const cardId = cardSchema.parse(url.searchParams.get("card"));
    const format = formatSchema.parse(url.searchParams.get("format"));
    const rendered = await renderVendorShareImage(slug, cardId, format);
    if (!rendered) return new Response("Not found", { status: 404 });
    return new Response(rendered.png, {
      headers: {
        "Cache-Control": rendered.status === "active" ? "public, max-age=3600, s-maxage=3600" : "private, no-store",
        "Content-Disposition": `inline; filename="${slug}-${cardId}-${format}.png"`,
        "Content-Type": "image/png",
        "X-Image-Dimensions": `1080x${format === "r34" ? "1440" : "1920"}`,
      },
    });
  } catch (error) {
    return toResponse(error);
  }
}
