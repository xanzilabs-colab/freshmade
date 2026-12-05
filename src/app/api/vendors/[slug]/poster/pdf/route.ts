import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import { renderVendorPoster } from "@/lib/vendor-poster";
import { toResponse } from "@/lib/errors";

export async function GET(_request: Request, context: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await context.params;
    const poster = await renderVendorPoster(slug, "portrait");
    if (!poster) return new Response("Not found", { status: 404 });
    const png = await sharp(Buffer.from(poster.svg)).png().toBuffer();
    const pdf = await PDFDocument.create();
    const page = pdf.addPage([419.53, 595.28]);
    const image = await pdf.embedPng(png);
    const scale = Math.min((page.getWidth() - 24) / image.width, (page.getHeight() - 24) / image.height);
    const width = image.width * scale;
    const height = image.height * scale;
    page.drawImage(image, { x: (page.getWidth() - width) / 2, y: (page.getHeight() - height) / 2, width, height });
    const bytes = await pdf.save();
    const body = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(body).set(bytes);
    return new Response(body, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${slug}-poster-a5.pdf"`,
        "Cache-Control": poster.status === "active" ? "public, max-age=3600" : "private, no-store",
      },
    });
  } catch (error) { return toResponse(error); }
}
