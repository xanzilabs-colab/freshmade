import { afterEach, describe, expect, it, vi } from "vitest";
import { adCampaignHref, trackAdCampaignClick } from "@/lib/ad-campaign-destination";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("adCampaignHref", () => {
  it("opens a vendor storefront for store campaigns", () => {
    expect(adCampaignHref({
      target_type: "store",
      target_item_id: null,
      vendors: { slug: "fresh-market" },
    })).toBe("/v/fresh-market");
  });

  it("opens the selected menu item for menu-item campaigns", () => {
    expect(adCampaignHref({
      target_type: "menu_item",
      target_item_id: "product-123",
      vendors: [{ slug: "fresh-market" }],
    })).toBe("/v/fresh-market/i/product-123");
  });

  it("falls back to the marketplace when the vendor slug is unavailable", () => {
    expect(adCampaignHref({
      target_type: "store",
      target_item_id: null,
      vendors: null,
    })).toBe("/");
  });
});

describe("trackAdCampaignClick", () => {
  it("uses a beacon so tracking can finish during navigation", async () => {
    const sendBeacon = vi.fn(() => true);
    const fetchMock = vi.fn();
    vi.stubGlobal("navigator", { sendBeacon });
    vi.stubGlobal("fetch", fetchMock);

    trackAdCampaignClick("campaign-123");

    expect(sendBeacon).toHaveBeenCalledOnce();
    expect(sendBeacon.mock.calls[0][0]).toBe("/api/ad-campaigns/campaign-123/track");
    expect(await sendBeacon.mock.calls[0][1].text()).toBe('{"type":"click"}');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("falls back to keepalive fetch when the browser cannot queue a beacon", () => {
    const sendBeacon = vi.fn(() => false);
    const fetchMock = vi.fn(() => Promise.resolve({ ok: true }));
    vi.stubGlobal("navigator", { sendBeacon });
    vi.stubGlobal("fetch", fetchMock);

    trackAdCampaignClick("campaign-123");

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/ad-campaigns/campaign-123/track",
      expect.objectContaining({ keepalive: true }),
    );
  });
});
