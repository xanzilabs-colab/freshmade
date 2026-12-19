import QRCode from "qrcode";

export async function generateVendorShareQr(storeUrl: string): Promise<string> {
  const svg = await QRCode.toString(storeUrl, {
    type: "svg",
    width: 1024,
    margin: 2,
    errorCorrectionLevel: "Q",
    color: { dark: "#111111", light: "#ffffff" },
  });
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
