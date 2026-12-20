// @/lib/promotion-badge.ts
export type PromoBadge = { top: string; bottom: string };
export type PromoIcon = "food" | "bird" | "truck" | "basket" | "cup";

const tidy = (value: string) => value.replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, " ").trim();
const WORD_NUMBERS: Record<string, string> = { one: "1", two: "2", three: "3", four: "4", another: "1" };
const asNumber = (value: string) => WORD_NUMBERS[value.toLowerCase()] ?? value;
const up = (value: string) => value.toUpperCase();
const NOT_AN_ITEM = new Set([
  "delivery", "shipping", "with", "when", "on", "for", "if", "to", "a", "the", "and", "your", "every",
  "any", "over", "this", "that", "at", "in", "of", "from", "until", "after", "before", "stock", "entry", "parking",
]);

/** Reads the promo wording and returns the two sticker lines, e.g. R0 / FEE, FREE / CHIPS, 20% / OFF. */
export function derivePromoBadge(...parts: (string | null | undefined)[]): PromoBadge | null {
  const text = tidy(parts.filter(Boolean).join(" . ")).toLowerCase();
  if (!text) return null;
  let m: RegExpMatchArray | null;

  // Free delivery -> R0 FEE
  if (/\bfree (?:delivery|shipping)\b|\bno delivery fee\b|\bdelivery(?: is|'s)? on us\b|\br ?0 (?:delivery|fee)\b|\bdelivery fee (?:is )?(?:waived|free)\b|\bzero delivery\b/.test(text)) {
    return { top: "R0", bottom: "FEE" };
  }
  // Buy 1 get 1
  m = text.match(/\bbuy (\d+|one|two|three|four)\b[^.!?]{0,40}?\bget (\d+|one|two|three|another)\b/);
  if (m) return { top: `BUY ${asNumber(m[1])}`, bottom: `GET ${asNumber(m[2])}` };
  // 2 for 1 / 2 for R50
  m = text.match(/\b(\d+) for (r ?)?(\d+)\b/);
  if (m) return { top: `${m[1]} FOR`, bottom: `${m[2] ? "R" : ""}${m[3]}` };
  // Free <item>
  for (const match of text.matchAll(/\bfree ([a-z]+)/g)) {
    if (NOT_AN_ITEM.has(match[1])) continue;
    return { top: "FREE", bottom: up(match[1]).slice(0, 9) };
  }
  // 20% off
  m = text.match(/\b(\d{1,3}) ?% ?(?:off|discount)\b/) ?? text.match(/\bsave (?:up to )?(\d{1,3}) ?%/);
  if (m) return { top: `${m[1]}%`, bottom: "OFF" };
  // R50 off
  m = text.match(/\br ?(\d+(?:[.,]\d+)?) ?(?:off|discount)\b/) ?? text.match(/\bsave (?:up to )?r ?(\d+)/);
  if (m) return { top: `R${m[1]}`, bottom: "OFF" };
  if (/\bhalf[ -]price\b/.test(text)) return { top: "HALF", bottom: "PRICE" };
  // Family combo, Lunch special, Weekend feast
  const occasion = text.match(/\b(family|party|lunch|dinner|breakfast|weekend|payday|friday|braai)\b/);
  const kind = text.match(/\b(combo|feast|special|deal|bundle|platter|meal)\b/);
  if (occasion && kind) return { top: up(occasion[1]), bottom: up(kind[1]) };
  if (kind?.[1] === "combo") return { top: "COMBO", bottom: "DEAL" };
  if (kind?.[1] === "bundle") return { top: "BUNDLE", bottom: "DEAL" };
  if (kind?.[1] === "platter") return { top: "PLATTER", bottom: "DEAL" };
  if (kind?.[1] === "feast") return { top: "FEAST", bottom: "TIME" };
  if (kind?.[1] === "special") return { top: "SPECIAL", bottom: "DEAL" };
  // Under R40 / From R20 / Only R35
  m = text.match(/\b(under|from|only|just)\s+r ?(\d+)/);
  if (m) return { top: up(m[1] === "just" ? "only" : m[1]), bottom: `R${m[2]}` };
  m = text.match(/\bfor (?:only )?r ?(\d+)/);
  if (m) return { top: "ONLY", bottom: `R${m[1]}` };
  if (/\btoday only\b/.test(text)) return { top: "TODAY", bottom: "ONLY" };
  if (/\bflash\b|\blimited time\b|\blast chance\b/.test(text)) return { top: "FLASH", bottom: "DEAL" };
  if (/\b(?:new|now open|grand opening|just landed)\b/.test(text)) return { top: "NEW", bottom: "" };
  return null;
}

/** Admin-set sticker text like "R0|FEE" or "FREE CHIPS" always wins over the auto sticker. */
export function parseBadgeText(value?: string | null): PromoBadge | null {
  const text = tidy(value ?? "");
  if (!text) return null;
  const parts = text.split(/[|\n/]/).map((part) => part.trim()).filter(Boolean);
  if (parts.length >= 2) return { top: up(parts[0]).slice(0, 9), bottom: up(parts[1]).slice(0, 9) };
  const words = text.split(" ");
  return words.length === 1
    ? { top: up(words[0]).slice(0, 9), bottom: "" }
    : { top: up(words[0]).slice(0, 9), bottom: up(words.slice(1).join(" ")).slice(0, 9) };
}

/** Finds a promo code written in the copy, e.g. "use code FREESHIP". */
export function derivePromoCode(text: string): string | null {
  const m = text.match(/\b[Cc]ode\s*:?\s*([A-Z][A-Z0-9]{3,15})\b/);
  return m ? m[1] : null;
}

export function derivePromoIcon(text: string): PromoIcon {
  const t = text.toLowerCase();
  if (/chicken|poultry|\bbirds?\b|livestock|\bhens?\b|rooster/.test(t)) return "bird";
  if (/kota|burger|pizza|wings|chips|meal|combo|feast|lunch|dinner|breakfast|platter|braai|bake|cake/.test(t)) return "food";
  if (/deliver|shipping|courier|parcel|truck|rider/.test(t)) return "truck";
  if (/grocer|spaza|basket|basics|pantry|market|produce|fresh/.test(t)) return "basket";
  if (/drink|beer|wine|liquor|alcohol|cider|juice|cooler|soda|cold/.test(t)) return "cup";
  return "food";
}

/** Splits a headline into at most two lines, like "Buy 2 Kotas," / "get free chips". */
export function splitHeadline(raw: string): string[] {
  let title = tidy(raw);
  if (!title) return [""];
  if (title.length > 48) title = `${title.slice(0, 47).trim()}…`;
  if (title.length <= 13) return [title];
  const punct = title.match(/^(.{4,}?[,.:;!?\u2014\u2013-])\s+(.{3,})$/);
  if (punct && punct[1].length <= 26 && punct[2].length <= 26) return [punct[1], punct[2]];
  const words = title.split(" ");
  if (words.length < 2) return [title];
  let best = 1;
  let bestGap = Infinity;
  for (let i = 1; i < words.length; i += 1) {
    const gap = Math.abs(words.slice(0, i).join(" ").length - words.slice(i).join(" ").length);
    if (gap < bestGap) { best = i; bestGap = gap; }
  }
  return [words.slice(0, best).join(" "), words.slice(best).join(" ")];
}

/* ---------- colour helpers: ad accent colour -> card gradient ---------- */
const HEX = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i;
const toRgb = (hex: string): [number, number, number] => {
  const m = hex.match(HEX)!;
  return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
};
export function mixHex(a: string, b: string, amountOfB: number) {
  const [ar, ag, ab] = toRgb(a);
  const [br, bg, bb] = toRgb(b);
  const mix = (x: number, y: number) => Math.round(x + (y - x) * amountOfB).toString(16).padStart(2, "0");
  return `#${mix(ar, br)}${mix(ag, bg)}${mix(ab, bb)}`;
}
export function gradientFromAccent(accent: string) {
  const base = HEX.test(accent) ? accent : "#439891";
  const ink = "#0B2A2A";
  const [r, g, b] = toRgb(base);
  return {
    g1: mixHex(base, ink, 0.32),
    g2: mixHex(base, ink, 0.7),
    dark: r > 170 && g > 90 && b < 120, // orange/yellow cards get the dark sticker
  };
}