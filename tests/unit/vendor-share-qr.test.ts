import jsQR from "jsqr";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { generateVendorShareQr } from "@/lib/vendor-share-qr";

describe("generateVendorShareQr", () => {
  it("creates a decodable QR code for the exact public store URL", async () => {
    const storeUrl = "https://fetcha.example/v/mamas-flame-grilled-kota?ref=poster";
    const dataUrl = await generateVendorShareQr(storeUrl);
    const svg = decodeURIComponent(dataUrl.slice(dataUrl.indexOf(",") + 1));
    const { data, info } = await sharp(Buffer.from(svg))
      .resize(1024, 1024)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const decoded = jsQR(new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength), info.width, info.height);
    expect(decoded?.data).toBe(storeUrl);
  });
});
