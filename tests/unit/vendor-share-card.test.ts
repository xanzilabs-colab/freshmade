import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { getRatingDisplay } from "@/lib/vendor-share-rating";
import { vendorShareCardDownloadMode } from "@/lib/vendor-share-card-download";
import { SHARE_CARDS, ShareCard } from "@/components/vendor/vendor-share-card";

function renderCard(index: number, input: {
  name: string;
  logoSrc?: string | null;
  average?: number | null;
  count?: number | null;
}) {
  return renderToStaticMarkup(createElement(ShareCard, {
    card: SHARE_CARDS[index],
    format: "r34",
    vendorName: input.name,
    logoSrc: input.logoSrc ?? null,
    rating: getRatingDisplay({ average: input.average ?? null, count: input.count ?? null }),
    qrDataUrl: "data:image/svg+xml,test",
  }));
}

describe("vendor share cards", () => {
  it("downloads up to four selected cards individually and larger selections as a ZIP", () => {
    expect(vendorShareCardDownloadMode(4)).toBe("individual");
    expect(vendorShareCardDownloadMode(5)).toBe("zip");
  });

  it("uses the card-specific fallback avatar and New state for a shop without a logo or reviews", () => {
    const markup = renderCard(0, { name: "Mo's" });
    expect(markup).toContain('src="/assets/share-cards-assets/logo-teal.webp"');
    expect(markup).toContain('alt="Mo&#x27;s logo"');
    expect(markup).toContain("New on Fetcha");
    expect(markup).not.toContain("<svg class=\"y\"");
  });

  it("shows a five-star average but no count for a shop with three reviews", () => {
    const markup = renderCard(1, { name: "Kota Corner", average: 5, count: 3 });
    expect(markup).toContain(">5.0</span>");
    expect(markup).toContain("New on Fetcha");
    expect(markup).not.toContain("(3 ratings)");
  });

  it("fills the badge with a real logo and shortens a large review count", () => {
    const name = "Mama Thandi's Flame-Grilled Chicken & Kota Corner";
    const markup = renderCard(2, { name, logoSrc: "data:image/png;base64,ZmFrZQ==", average: 4.96, count: 2_340 });
    expect(markup).toContain('class="shop t shop--real-logo"');
    expect(markup).toContain('src="data:image/png;base64,ZmFrZQ=="');
    expect(markup).toContain("2.3k+ ratings");
    expect(markup).toContain("Mama Thandi&#x27;s Flame-Grilled Chicken &amp; Kota Corner");
    expect(markup).not.toContain("The Burger Spot");
  });

  it("keeps accented and emoji shop names intact and uses the one-line card treatment", () => {
    const markup = renderCard(4, { name: "Café Māmā 🍟", average: 4.5, count: 4 });
    expect(markup).toContain('class="name name--single"');
    expect(markup).toContain("Café Māmā 🍟");
    expect(markup).toContain(">4.5</span>");
  });
});
