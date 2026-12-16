import { describe, expect, it } from "vitest";
import { dominantAdImageAccentColor } from "@/lib/ad-image-color";
import { DEFAULT_AD_CAMPAIGN_ACCENT_COLOR } from "@/lib/ad-templates";

function pixels(colors: [number, number, number, number, number][]) {
  const data = new Uint8ClampedArray(colors.reduce((length, [, , , , count]) => length + count * 4, 0));
  let offset = 0;
  for (const [red, green, blue, alpha, count] of colors) {
    for (let index = 0; index < count; index += 1) {
      data.set([red, green, blue, alpha], offset);
      offset += 4;
    }
  }
  return data;
}

describe("dominantAdImageAccentColor", () => {
  it("chooses a dominant saturated photo color while ignoring white space and transparency", () => {
    const accent = dominantAdImageAccentColor(pixels([
      [232, 90, 24, 255, 80],
      [35, 100, 220, 255, 25],
      [250, 250, 250, 255, 100],
      [0, 255, 0, 0, 100],
    ]));
    const red = parseInt(accent.slice(1, 3), 16);
    const green = parseInt(accent.slice(3, 5), 16);
    const blue = parseInt(accent.slice(5, 7), 16);

    expect(accent).toMatch(/^#[0-9A-F]{6}$/);
    expect(red).toBeGreaterThan(green);
    expect(green).toBeGreaterThan(blue);
  });

  it("uses the default campaign color when the image has no usable color pixels", () => {
    expect(dominantAdImageAccentColor(pixels([
      [128, 128, 128, 255, 30],
      [0, 0, 0, 0, 20],
    ]))).toBe(DEFAULT_AD_CAMPAIGN_ACCENT_COLOR);
  });
});
