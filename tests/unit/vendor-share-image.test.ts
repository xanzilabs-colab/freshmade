import { beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { renderVendorShareImage, VENDOR_SHARE_CARD_IDS } from "@/lib/vendor-share-image";

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  maybeSingle: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: () => ({ from: mocks.from }),
}));

beforeEach(() => {
  const query = { select: mocks.select, eq: mocks.eq, maybeSingle: mocks.maybeSingle };
  mocks.from.mockReturnValue(query);
  mocks.select.mockReturnValue(query);
  mocks.eq.mockReturnValue(query);
  mocks.maybeSingle.mockResolvedValue({
    data: { business_name: "Test Kitchen", slug: "test-kitchen", status: "active", is_demo: false },
    error: null,
  });
  process.env.NEXT_PUBLIC_APP_URL = "https://app.getfetcha.co.za";
});

describe("vendor WhatsApp share-card images", () => {
  it("renders all current card designs at both supported export sizes", async () => {
    for (const cardId of VENDOR_SHARE_CARD_IDS) {
      for (const [format, expectedHeight] of [["r34", 1440], ["r916", 1920]] as const) {
        const rendered = await renderVendorShareImage("test-kitchen", cardId, format);
        if (!rendered) throw new Error("Share image was not rendered.");
        const metadata = await sharp(rendered.png).metadata();
        expect(metadata).toMatchObject({ format: "png", width: 1080, height: expectedHeight });
      }
    }
  }, 30_000);
});
