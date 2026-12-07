import sharp from "sharp";
import { z } from "zod";
import { renderVendorPoster } from "@/lib/vendor-poster";
import { toResponse } from "@/lib/errors";

const Format = z.enum(["portrait", "landscape"]);

export async function GET(request: Request, context: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await context.params;
    const url = new URL(request.url);
    const format = Format.parse(url.searchParams.get("format") ?? "portrait");
    const output = z.enum(["svg", "png", "qr"]).parse(url.searchParams.get("output") ?? "svg");
    const poster = await renderVendorPoster(slug, format);
    if (!poster) return new Response("Not found", { status: 404 });
    const headers = {
      "Cache-Control": poster.status === "active" ? "public, max-age=3600, s-maxage=3600" : "private, no-store",
      "Content-Disposition": `inline; filename="${slug}-${format}.${output === "qr" ? "svg" : output}"`,
    };
    if (output === "qr") return new Response(poster.qrSvg, { headers: { ...headers, "Content-Type": "image/svg+xml; charset=utf-8" } });
    if (output === "svg") return new Response(poster.svg, { headers: { ...headers, "Content-Type": "image/svg+xml; charset=utf-8" } });
    const png = await sharp(Buffer.from(poster.svg)).png().toBuffer();
    return new Response(png, { headers: { ...headers, "Content-Type": "image/png" } });
  } catch (error) { return toResponse(error); }
}
