import { afterEach, describe, expect, it, vi } from "vitest";
import { deliveryFees, legFee } from "@/lib/fees";
import { nearestNeighbour, parseCoordinates } from "@/lib/geo";
import { outboxRetry } from "@/lib/notification-retry";
import { canTransition } from "@/lib/order-transitions";
import { priceLines, type Promo } from "@/lib/pricing";
import { parseItemCaption, parsePrice, parseVendorOrderCommand } from "@/lib/wa/bot/parse";
import { demoVendorsEnabled } from "@/lib/env";
import { customerSessionErrorMessage } from "@/lib/customer-session-error";
import { drivingDistances } from "@/lib/routing";
import { oneRelation } from "@/lib/supabase/relations";
import { groupByMenuCategory, menuCategoryOptions } from "@/lib/menu-categories";
import { cartLineKey, resolveProductOptions, type ProductOptionGroup } from "@/lib/product-options";
import { validateVendorPrivateDocument } from "@/lib/vendor-private-documents";
import { zernioProvider } from "@/lib/wa/zernio";
import { assertPaymentProviderReady, isPaystackTestMode, paymentAccountingProvider } from "@/lib/payments";
import { customerOrderStatusLabel, customerOrderStep, customerOrderSteps } from "@/lib/customer-order-status";
import { isWhatsAppAuthEnabled } from "@/lib/whatsapp-auth";
import {
  isPromotionBannerTemplateKey,
  isSafePromotionBannerHref,
  PROMOTION_BANNER_TEMPLATES,
} from "@/lib/promotion-banner-templates";
import { isMissingLoginCodeTemplateError } from "@/lib/whatsapp-login-fallback";

vi.mock("server-only", () => ({}));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("demo vendor visibility setting", () => {
  it("only enables demo vendors for the explicit true value", () => {
    expect(demoVendorsEnabled("true")).toBe(true);
    expect(demoVendorsEnabled("false")).toBe(false);
    expect(demoVendorsEnabled(undefined)).toBe(false);
  });

  describe("demo payment mode", () => {
    it("allows demo checkouts with Paystack test mode", () => {
      vi.stubEnv("PAYMENT_PROVIDER", "paystack");
      vi.stubEnv("PAYSTACK_MODE", "test");
      vi.stubEnv("NODE_ENV", "production");

      expect(() => assertPaymentProviderReady({ demoOrder: true })).not.toThrow();
    });

    it("never allows demo checkouts to use live Paystack", () => {
      vi.stubEnv("PAYMENT_PROVIDER", "paystack");
      vi.stubEnv("PAYSTACK_MODE", "live");
      vi.stubEnv("NODE_ENV", "development");

      expect(() => assertPaymentProviderReady({ demoOrder: true })).toThrow("Demo-shop orders require Paystack test mode.");
    });

    it("allows sandbox checkout for real shops without enabling live charges", () => {
      vi.stubEnv("PAYMENT_PROVIDER", "paystack");
      vi.stubEnv("PAYSTACK_MODE", "test");
      vi.stubEnv("NODE_ENV", "production");

      expect(() => assertPaymentProviderReady()).not.toThrow();
      expect(paymentAccountingProvider("paystack")).toBe("paystack_test");
      expect(isPaystackTestMode()).toBe(true);
    });

    it("keeps live Paystack checkout available for real shops", () => {
      vi.stubEnv("PAYMENT_PROVIDER", "paystack");
      vi.stubEnv("PAYSTACK_MODE", "live");
      vi.stubEnv("NODE_ENV", "production");

      expect(() => assertPaymentProviderReady()).not.toThrow();
      expect(paymentAccountingProvider("paystack")).toBe("paystack");
      expect(isPaystackTestMode()).toBe(false);
    });
  });
});

describe("promotion banner link validation", () => {
  it("allows anchors, site paths and HTTP links", () => {
    expect(isSafePromotionBannerHref("#market-results")).toBe(true);
    expect(isSafePromotionBannerHref("/v/local-shop")).toBe(true);
    expect(isSafePromotionBannerHref("https://example.com/campaign")).toBe(true);
  });

  it("rejects script URLs and protocol-relative external URLs", () => {
    expect(isSafePromotionBannerHref("javascript:alert(1)")).toBe(false);
    expect(isSafePromotionBannerHref("//example.com")).toBe(false);
    expect(isSafePromotionBannerHref("/\\\\example.com")).toBe(false);
  });
});

describe("admin promotion templates", () => {
  it.each([
    ["weekend-feast-hero", "full_banner"],
    ["payday-combo-split", "two_liner"],
    ["flash-deal-strip", "single_hook"],
  ] as const)("makes the vendor %s campaign template available in its matching admin group", (key, groupKey) => {
    const template = PROMOTION_BANNER_TEMPLATES.find((item) => item.key === key);
    expect(template?.groupKey).toBe(groupKey);
    expect(isPromotionBannerTemplateKey(key)).toBe(true);
  });

  it("rejects template keys that are not available to the admin publisher", () => {
    expect(isPromotionBannerTemplateKey("store_card")).toBe(false);
    expect(isPromotionBannerTemplateKey(null)).toBe(false);
  });
});

describe("WhatsApp login template fallback", () => {
  it("recognizes a missing login_code template without exposing provider wording", () => {
    expect(isMissingLoginCodeTemplateError('WhatsApp code delivery failed: Zernio: {"error":"No template found with name login_code"}')).toBe(true);
    expect(isMissingLoginCodeTemplateError("Template login_code does not exist.")).toBe(true);
  });

  it("does not mistake unrelated WhatsApp delivery errors for a missing template", () => {
    expect(isMissingLoginCodeTemplateError("Zernio is temporarily unavailable.")).toBe(false);
    expect(isMissingLoginCodeTemplateError("The login_code template variable is invalid.")).toBe(false);
  });
});

describe("customer order status tracking", () => {
  it.each([
    ["awaiting_vendor", "delivery", "Waiting for shop acceptance", 0],
    ["preparing", "delivery", "Being prepared", 1],
    ["ready", "delivery", "Waiting for a driver to collect your order", 2],
    ["picked_up", "delivery", "Driver picked up your order", 3],
    ["out_for_delivery", "delivery", "Driver is on the way", 4],
    ["delivered", "delivery", "Delivered", 5],
    ["ready", "collection", "Ready for collection", 2],
    ["collected", "collection", "Collected", 3],
  ] as const)("maps %s (%s) to the correct customer status and step", (status, fulfilment, label, step) => {
    expect(customerOrderStatusLabel({ status, fulfilment })).toBe(label);
    expect(customerOrderStep({ status, fulfilment })).toBe(step);
  });

  it("uses different progress timelines for delivery and collection", () => {
    expect(customerOrderSteps("delivery")).toHaveLength(6);
    expect(customerOrderSteps("collection")).toHaveLength(4);
  });
});

describe("WhatsApp authentication feature flag", () => {
  it("is enabled only by the explicit true value", () => {
    vi.stubEnv("NEXT_PUBLIC_WHATSAPP_AUTH_ENABLED", "true");
    expect(isWhatsAppAuthEnabled()).toBe(true);
    vi.stubEnv("NEXT_PUBLIC_WHATSAPP_AUTH_ENABLED", "false");
    expect(isWhatsAppAuthEnabled()).toBe(false);
    vi.stubEnv("NEXT_PUBLIC_WHATSAPP_AUTH_ENABLED", "");
    expect(isWhatsAppAuthEnabled()).toBe(false);
  });
});

describe("vendor WhatsApp order commands", () => {
  it.each([
    ["ACCEPT 42", { action: "accept", orderNumber: 42 }],
    ["decline #42", { action: "decline", orderNumber: 42 }],
    ["Ready 42", { action: "ready", orderNumber: 42 }],
    ["collected #42", { action: "collected", orderNumber: 42 }],
  ])("parses %s", (text, expected) => {
    expect(parseVendorOrderCommand(text)).toEqual(expected);
  });

  it.each(["accept", "accept 0", "accept 9007199254740992", "cancel 42", "orders 42"])("rejects invalid command %s", (text) => {
    expect(parseVendorOrderCommand(text)).toBeNull();
  });
});

describe("Supabase to-one relations", () => {
  it("normalizes object and array relation responses", () => {
    const vendor = { business_name: "Mma's Home Kitchen" };
    expect(oneRelation(vendor)).toEqual(vendor);
    expect(oneRelation([vendor])).toEqual(vendor);
    expect(oneRelation([])).toBeNull();
    expect(oneRelation(null)).toBeNull();
  });
});

describe("menu category grouping", () => {
  it("groups products by category in their original display order", () => {
    expect(groupByMenuCategory([
      { name: "Kota", menu_category: "Kotas" },
      { name: "Chips", menu_category: "Sides" },
      { name: "Another kota", menu_category: "Kotas" },
      { name: "Unsorted item", menu_category: null },
    ])).toEqual([
      { category: "Kotas", products: [{ name: "Kota", menu_category: "Kotas" }, { name: "Another kota", menu_category: "Kotas" }] },
      { category: "Sides", products: [{ name: "Chips", menu_category: "Sides" }] },
      { category: "Other", products: [{ name: "Unsorted item", menu_category: null }] },
    ]);
  });

  it("offers categories already present in the vendor menu", () => {
    expect(menuCategoryOptions()).toContain("Platters");
    expect(menuCategoryOptions()).toContain("Combos");
    expect(menuCategoryOptions(["Buckets", "Sharing", "Buckets"])).toContain("Buckets");
    expect(menuCategoryOptions(["Buckets", "Sharing", "Buckets"]).filter((category) => category === "Buckets")).toHaveLength(1);
    expect(menuCategoryOptions(["Buckets", "Sharing"])).toContain("Sharing");
  });

  describe("private vendor document validation", () => {
    it("accepts PDF evidence and image selfies only", () => {
      expect(validateVendorPrivateDocument("id_document", Buffer.from("%PDF-1.7"), "application/pdf")).toBe("pdf");
      expect(validateVendorPrivateDocument("bank_proof", Buffer.from("%PDF-1.7"), "application/pdf")).toBe("pdf");
      expect(validateVendorPrivateDocument("selfie", Buffer.from([0xff, 0xd8, 0xff]), "image/jpeg")).toBe("jpg");
      expect(() => validateVendorPrivateDocument("selfie", Buffer.from("%PDF-1.7"), "application/pdf")).toThrow("selfie as a JPEG");
      expect(() => validateVendorPrivateDocument("id_document", Buffer.from("%PDF-1.7"), "image/png")).toThrow("contents do not match");
    });

    describe("Zernio onboarding attachments", () => {
      it("recognizes PDF attachments as documents for identity verification", () => {
        const [message] = zernioProvider.parseWebhook(JSON.stringify({
          event: "message.received",
          timestamp: "2026-01-01T00:00:00.000Z",
          message: {
            platform: "whatsapp",
            platformMessageId: "provider-message-1",
            sender: { phoneNumber: "+27820000000" },
            attachments: [{ type: "file", url: "/v1/whatsapp/media/private-file", mimeType: "application/pdf" }],
          },
        }));
        expect(message).toMatchObject({ kind: "document", mediaUrl: "/v1/whatsapp/media/private-file", mime: "application/pdf" });
      });
    });

    it("recognizes WhatsApp file/document attachments even when Zernio omits the MIME type", () => {
      const [message] = zernioProvider.parseWebhook(JSON.stringify({
        event: "message.received",
        timestamp: "2026-01-01T00:00:00.000Z",
        message: {
          platform: "whatsapp",
          platformMessageId: "provider-document-1",
          sender: { phoneNumber: "+27820000000" },
          attachments: [{ type: "document", url: "/v1/whatsapp/media/private-file" }],
        },
      }));

      expect(message).toMatchObject({ kind: "document", mediaUrl: "/v1/whatsapp/media/private-file" });
    });

    it("normalizes document MIME parameters before classifying attachments", () => {
      const [message] = zernioProvider.parseWebhook(JSON.stringify({
        event: "message.received",
        timestamp: "2026-01-01T00:00:00.000Z",
        message: {
          platform: "whatsapp",
          platformMessageId: "provider-document-2",
          sender: { phoneNumber: "+27820000000" },
          attachments: [{ type: "file", url: "/v1/whatsapp/media/private-file", mimeType: "application/pdf; charset=binary" }],
        },
      }));

      expect(message).toMatchObject({ kind: "document", mime: "application/pdf" });
    });
  });
});

describe("customer session failures", () => {
  it("explains how to restore guest ordering when anonymous sign-in is disabled", () => {
    expect(customerSessionErrorMessage(new Error("Anonymous sign-ins are disabled"))).toContain("Enable Anonymous Sign-Ins");
  });

  it("provides an actionable fallback for other session failures", () => {
    expect(customerSessionErrorMessage(new Error("Network error"))).toContain("sign in");
  });
});

describe("notification outbox retries", () => {
  it("retries after one and five minutes, then fails on the third attempt", () => {
    const now = Date.parse("2026-01-01T00:00:00.000Z");
    expect(outboxRetry(1, now)).toEqual({ status: "pending", nextAttemptAt: "2026-01-01T00:01:00.000Z" });
    expect(outboxRetry(2, now)).toEqual({ status: "pending", nextAttemptAt: "2026-01-01T00:05:00.000Z" });
    expect(outboxRetry(3, now)).toEqual({ status: "failed", nextAttemptAt: null });
  });
});

describe("order transition permissions", () => {
  it("requires a driver to move an order through out-for-delivery before delivery", () => {
    expect(canTransition("picked_up", "out_for_delivery", "driver")).toBe(true);
    expect(canTransition("picked_up", "delivered", "driver")).toBe(false);
    expect(canTransition("out_for_delivery", "delivered", "driver")).toBe(true);
    expect(canTransition("out_for_delivery", "delivered", "vendor")).toBe(false);
  });
});

describe("priceLines", () => {
  it("allocates bundle savings without cent drift and applies single promos to leftover units", () => {
    const promos: Promo[] = [
      { id: "bundle", type: "bundle", percent_off: null, amount_off_cents: null, bundle_price_cents: 700, items: [{ product_id: "scones", quantity: 2 }, { product_id: "tea", quantity: 1 }] },
      { id: "amount", type: "amount", percent_off: null, amount_off_cents: 10, bundle_price_cents: null, items: [{ product_id: "scones", quantity: 1 }] },
    ];
    const result = priceLines([{ productId: "scones", qty: 3, unitPrice: 299 }, { productId: "tea", qty: 1, unitPrice: 150 }], promos);
    expect(result.reduce((sum, line) => sum + line.discount, 0)).toBe(58);
  });

  it("never discounts an amount-off unit below one cent", () => {
    const promo: Promo = { id: "max", type: "amount", percent_off: null, amount_off_cents: 500, bundle_price_cents: null, items: [{ product_id: "item", quantity: 1 }] };
    expect(priceLines([{ productId: "item", qty: 2, unitPrice: 99 }], [promo])[0].discount).toBe(196);
  });

  it("prices two configurations of one product independently", () => {
    const promo: Promo = { id: "ten-percent", type: "percent", percent_off: 10, amount_off_cents: null, bundle_price_cents: null, items: [{ product_id: "item", quantity: 1 }] };
    const result = priceLines([
      { productId: "item", qty: 1, unitPrice: 1000 },
      { productId: "item", qty: 1, unitPrice: 1500 },
    ], [promo]);
    expect(result.map((line) => line.discount)).toEqual([100, 150]);
  });
});

describe("product option selections", () => {
  const groups: ProductOptionGroup[] = [
    {
      id: "sizes",
      name: "Size",
      selection_type: "single",
      is_required: true,
      max_selections: null,
      product_options: [
        { id: "regular", name: "Regular", price_delta_cents: 0 },
        { id: "large", name: "Large", price_delta_cents: 1500 },
      ],
    },
    {
      id: "extras",
      name: "Extras",
      selection_type: "multiple",
      is_required: false,
      max_selections: null,
      product_options: [{ id: "egg", name: "Fried egg", price_delta_cents: 800 }],
    },
  ];

  it("requires the mandatory choice and totals chosen extras", () => {
    expect(() => resolveProductOptions(groups, ["egg"])).toThrow("Choose an option for Size.");
    expect(resolveProductOptions(groups, ["large", "egg"])).toMatchObject({
      priceDeltaCents: 2300,
      snapshot: [{ group_name: "Size" }, { group_name: "Extras" }],
    });
  });

  it("rejects stale option IDs and identifies cart lines by their chosen options", () => {
    expect(() => resolveProductOptions(groups, ["regular", "removed-option"])).toThrow("no longer available");
    expect(cartLineKey("product", ["large", "egg"])).toBe(cartLineKey("product", ["egg", "large"]));
  });
});

describe("deliveryFees", () => {
  const bands = [
    { max_m: 3500, fee_cents: 1200 },
    { max_m: 6500, fee_cents: 1800 },
    { max_m: 9500, fee_cents: 2500 },
    { min_m: 9600, max_m: 12000, min_fee_cents: 3200, max_fee_cents: 3500 },
  ];
  it("charges each delivery leg using the exact distance tiers", () => {
    expect(deliveryFees({ far: 6500, near: 1200 })).toEqual({ far: 2150, near: 1200 });
  });
  it("uses the supplied tier boundaries and interpolates Tier 4 in integer cents", () => {
    expect(legFee(3500, bands)).toBe(1200);
    expect(legFee(3501, bands)).toBe(1800);
    expect(legFee(6501, bands)).toBe(2500);
    expect(legFee(9500, bands)).toBe(2500);
    expect(legFee(9501, bands)).toBe(3200);
    expect(legFee(9600, bands)).toBe(3200);
    expect(legFee(10800, bands)).toBe(3350);
    expect(legFee(12000, bands)).toBe(3500);
  });
  it("returns null beyond the final band", () => {
    expect(legFee(12001, bands)).toBeNull();
    expect(deliveryFees({ far: 12001 })).toBeNull();
    expect(legFee(Number.POSITIVE_INFINITY, bands)).toBeNull();
  });
});

describe("drivingDistances", () => {
  it("requests Google road routes from each vendor pickup to the customer", async () => {
    vi.stubEnv("GOOGLE_MAPS_SERVER_API_KEY", "test-routes-key");
    const fetchMock = vi.fn().mockImplementation((_input: RequestInfo | URL, init?: RequestInit) => {
      const request = JSON.parse(String(init?.body)) as {
        destination: { location: { latLng: { longitude: number } } };
      };
      const length = request.destination.location.latLng.longitude === 29.51 ? 12345 : 23456;
      return Promise.resolve(new Response(JSON.stringify({
        routes: [{ distanceMeters: length, duration: "1200s" }],
      }), { status: 200 }));
    });
    vi.stubGlobal("fetch", fetchMock);
    const destinations = [
      { id: "vendor-a", lat: -24.21, lng: 29.51 },
      { id: "vendor-b", lat: -24.22, lng: 29.52 },
    ];

    await expect(drivingDistances({ lat: -24.2, lng: 29.5 }, destinations)).resolves.toEqual({
      "vendor-a": 12345,
      "vendor-b": 23456,
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "https://routes.googleapis.com/directions/v2:computeRoutes",
      expect.objectContaining({ method: "POST" }),
    );
    expect(fetchMock.mock.calls[0][1]?.headers).toMatchObject({ "X-Goog-Api-Key": "test-routes-key" });
  });

});

describe("WhatsApp item captions", () => {
  it.each([
    ["Pap & Chicken - 45", { name: "Pap & Chicken", priceCents: 4500 }],
    ["Cupcakes R60", { name: "Cupcakes", priceCents: 6000 }],
    ["Scones 35,50", { name: "Scones", priceCents: 3550 }],
    ["45", null],
    ["Item2 45", { name: "Item2", priceCents: 4500 }],
  ])("parses %s", (caption, expected) => expect(parseItemCaption(caption)).toEqual(expected));
  it("rejects malformed or zero prices", () => {
    expect(parsePrice("0")).toBeNull();
    expect(parsePrice("tomatoes 20")).toBeNull();
  });
});

describe("nearestNeighbour", () => {
  it("orders the nearest stop from the current location", () => {
    const points = [{ name: "far", lat: -24.21, lng: 29.5 }, { name: "near", lat: -24.2, lng: 29.51 }];
    expect(nearestNeighbour({ lat: -24.2, lng: 29.5 }, points).map((point) => point.name)).toEqual(["near", "far"]);
  });

  describe("parseCoordinates", () => {
    it("uses unlocated marketplace discovery when coordinates are absent", () => {
      expect(parseCoordinates(null, null)).toBeNull();
      expect(parseCoordinates("0", "0")).toEqual({ lat: 0, lng: 0 });
    });
    it("rejects incomplete or out-of-range coordinates", () => {
      expect(parseCoordinates("0", null)).toBeNull();
      expect(parseCoordinates("91", "0")).toBeNull();
    });
  });
});
