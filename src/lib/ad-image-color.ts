import { DEFAULT_AD_CAMPAIGN_ACCENT_COLOR } from "@/lib/ad-templates";

type ColorBucket = {
  score: number;
  weight: number;
  red: number;
  green: number;
  blue: number;
};

function rgbToHsl(red: number, green: number, blue: number) {
  const r = red / 255;
  const g = green / 255;
  const b = blue / 255;
  const maximum = Math.max(r, g, b);
  const minimum = Math.min(r, g, b);
  const difference = maximum - minimum;
  const lightness = (maximum + minimum) / 2;
  let hue = 0;
  let saturation = 0;

  if (difference > 0) {
    saturation = difference / (1 - Math.abs(2 * lightness - 1));
    if (maximum === r) hue = ((g - b) / difference + (g < b ? 6 : 0)) / 6;
    else if (maximum === g) hue = ((b - r) / difference + 2) / 6;
    else hue = ((r - g) / difference + 4) / 6;
  }

  return { hue, saturation, lightness };
}

function hslToHex(hue: number, saturation: number, lightness: number) {
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const segment = hue * 6;
  const secondary = chroma * (1 - Math.abs(segment % 2 - 1));
  const match = lightness - chroma / 2;
  const channels = segment < 1 ? [chroma, secondary, 0]
    : segment < 2 ? [secondary, chroma, 0]
      : segment < 3 ? [0, chroma, secondary]
        : segment < 4 ? [0, secondary, chroma]
          : segment < 5 ? [secondary, 0, chroma]
            : [chroma, 0, secondary];
  return `#${channels.map((channel) => Math.round((channel + match) * 255).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
}

export function dominantAdImageAccentColor(pixels: Uint8ClampedArray) {
  const buckets = new Map<string, ColorBucket>();
  for (let index = 0; index + 3 < pixels.length; index += 4) {
    const alpha = pixels[index + 3];
    if (alpha < 160) continue;

    const red = pixels[index];
    const green = pixels[index + 1];
    const blue = pixels[index + 2];
    const { hue, saturation, lightness } = rgbToHsl(red, green, blue);
    if (saturation < 0.16 || lightness < 0.12 || lightness > 0.9) continue;

    const key = `${Math.floor(hue * 18)}:${Math.floor(saturation * 4)}:${Math.floor(lightness * 4)}`;
    const weight = (0.55 + saturation * 0.75) * (1 - Math.abs(lightness - 0.52) * 0.45);
    const bucket = buckets.get(key) ?? { score: 0, weight: 0, red: 0, green: 0, blue: 0 };
    bucket.score += weight;
    bucket.weight += weight;
    bucket.red += red * weight;
    bucket.green += green * weight;
    bucket.blue += blue * weight;
    buckets.set(key, bucket);
  }

  let dominant: ColorBucket | undefined;
  for (const bucket of buckets.values()) {
    if (!dominant || bucket.score > dominant.score) dominant = bucket;
  }
  if (!dominant || dominant.weight === 0) return DEFAULT_AD_CAMPAIGN_ACCENT_COLOR;

  const { hue, saturation, lightness } = rgbToHsl(
    dominant.red / dominant.weight,
    dominant.green / dominant.weight,
    dominant.blue / dominant.weight,
  );
  return hslToHex(hue, Math.max(0.42, Math.min(0.78, saturation)), Math.max(0.34, Math.min(0.62, lightness)));
}
