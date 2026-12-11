"use client";

import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import { AD_TEMPLATES, adCampaignPrice, type AdPlacement, type AdTemplateType } from "@/lib/ad-templates";

type Campaign = {
  id: string;
  placement: AdPlacement;
  template_type: AdTemplateType;
  duration_code: "24h" | "48h" | "72h" | "7d";
  price: number;
  headline: string | null;
  subtext: string | null;
  cta_label: string;
  image_url: string | null;
  accent_color: string;
  status: string;
  payment_method: string;
  impressions_count: number;
  clicks_count: number;
  expires_at: string | null;
};

type MenuItem = { id: string; name: string; product_images?: { url: string }[] };

const placements: { value: AdPlacement; label: string }[] = [
  { value: "hero_carousel", label: "Top Hero Carousel" },
  { value: "mid_banner", label: "Mid-Page Banner" },
  { value: "thin_strip", label: "Thin Hook Strip" },
  { value: "sponsored_listing", label: "Sponsored Store/Category Pin" },
];
const placementDescriptions: Record<AdPlacement, string> = {
  hero_carousel: "Large customer-home banner",
  mid_banner: "Featured banner between shop rows",
  thin_strip: "Compact urgency message",
  sponsored_listing: "Pinned store card in search and categories",
};
const durations = [
  { value: "24h" as const, label: "24 Hours" },
  { value: "48h" as const, label: "48 Hours" },
  { value: "72h" as const, label: "72 Hours" },
  { value: "7d" as const, label: "7 Days" },
];

function countdown(value: string | null) {
  if (!value) return "";
  const minutes = Math.max(0, Math.ceil((Date.parse(value) - Date.now()) / 60_000));
  return `Ends in ${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function AdPreview({ placement, template, headline, subtext, cta, imageUrl, accent }: {
  placement: AdPlacement;
  template: AdTemplateType;
  headline: string;
  subtext: string;
  cta: string;
  imageUrl: string;
  accent: string;
}) {
  if (placement === "sponsored_listing") return <article className="ad-preview ad-preview--store">
    <div className="ad-preview-store-image">Your store</div>
    <div><span className="ad-preview-sponsored">Sponsored</span><h3>FreshMade Local Shop</h3><p>Open menu · Fast local delivery</p></div>
  </article>;
  if (template === "single_hook") return <article className="ad-preview ad-preview--strip" style={{ background: accent }}>
    {imageUrl && <Image src={imageUrl} alt="" width={48} height={48} unoptimized />}
    <strong>{headline || "Your promo hook"}</strong><span>{cta || "View Deal"} →</span>
  </article>;
  if (template === "two_liner") return <article className="ad-preview ad-preview--split" style={{ background: accent }}>
    <div><h3>{headline || "Your headline"}</h3><p>{subtext || "Your offer details"}</p><span>{cta || "Claim Deal"}</span></div>
    {imageUrl && <Image src={imageUrl} alt="" width={96} height={96} unoptimized />}
  </article>;
  return <article className="ad-preview ad-preview--hero" style={{ background: accent }}>
    {imageUrl && <Image src={imageUrl} alt="" fill sizes="320px" unoptimized />}
    <div><h3>{headline || "Your headline"}</h3><p>{subtext || "Your offer details"}</p><span>{cta || "Order Now"}</span></div>
  </article>;
}

export function AdCampaignBuilder() {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [available, setAvailable] = useState(0);
  const [placement, setPlacement] = useState<AdPlacement>("hero_carousel");
  const [template, setTemplate] = useState<AdTemplateType>("full_hero");
  const [duration, setDuration] = useState<"24h" | "48h" | "72h" | "7d">("24h");
  const [headline, setHeadline] = useState("");
  const [subtext, setSubtext] = useState("");
  const [cta, setCta] = useState("Order Now");
  const [accent, setAccent] = useState("#E63946");
  const [imageUrl, setImageUrl] = useState("");
  const [targetType, setTargetType] = useState<"store" | "menu_item">("store");
  const [targetItemId, setTargetItemId] = useState("");
  const [categorySlug, setCategorySlug] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function load() {
    const [campaignResponse, menuResponse] = await Promise.all([
      fetch("/api/vendor/ad-campaigns", { cache: "no-store" }),
      fetch("/api/vendor/menu", { cache: "no-store" }),
    ]);
    const campaignBody = await campaignResponse.json() as { campaigns?: Campaign[]; availableForRequest?: number; error?: string };
    const menuBody = await menuResponse.json() as { products?: MenuItem[]; error?: string };
    if (!campaignResponse.ok || !menuResponse.ok) throw new Error(campaignBody.error ?? menuBody.error ?? "Could not load campaigns.");
    setCampaigns(campaignBody.campaigns ?? []);
    setAvailable(Number(campaignBody.availableForRequest ?? 0));
    setItems(menuBody.products ?? []);
  }

  useEffect(() => { void load().catch((reason) => setError(reason instanceof Error ? reason.message : "Could not load campaigns.")); }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("adPayment") !== "verify") return;
    const reference = params.get("reference");
    if (!reference) return;
    void (async () => {
      try {
        const response = await fetch("/api/vendor/ad-campaigns/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reference }),
        });
        const body = await response.json() as { error?: string };
        if (!response.ok) throw new Error(body.error ?? "Could not verify campaign payment.");
        window.history.replaceState({}, "", "/vendor/promotions");
        setMessage("Payment confirmed. Your campaign is waiting for admin review.");
        await load();
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "Could not verify campaign payment.");
      }
    })();
  }, []);

  const templates = useMemo(() => AD_TEMPLATES.filter((item) => item.placement === placement), [placement]);
  const price = adCampaignPrice(placement, duration);
  const savings = placement === "hero_carousel"
    ? { "24h": null, "48h": "R20 saved", "72h": "R45 saved", "7d": "R0 saved" }[duration]
    : null;

  function selectPlacement(value: AdPlacement) {
    setPlacement(value);
    if (value === "sponsored_listing") {
      setTemplate("store_card");
      return;
    }
    const next = AD_TEMPLATES.find((item) => item.placement === value);
    if (next) applyTemplate(next.id);
  }

  function applyTemplate(id: string) {
    const next = AD_TEMPLATES.find((item) => item.id === id);
    if (!next) return;
    setTemplate(next.templateType);
    setHeadline(next.headline);
    setSubtext(next.subtext);
    setCta(next.ctaLabel);
    setAccent(next.accentColor);
    setImageUrl(next.imageUrl);
  }

  async function uploadImage(file: File | undefined) {
    if (!file) return;
    setBusy("upload");
    setError("");
    try {
      const form = new FormData();
      form.set("image", file);
      const response = await fetch("/api/vendor/ad-campaigns/upload", { method: "POST", body: form });
      const body = await response.json() as { imageUrl?: string; error?: string };
      if (!response.ok || !body.imageUrl) throw new Error(body.error ?? "Could not upload image.");
      setImageUrl(body.imageUrl);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not upload image.");
    } finally {
      setBusy("");
    }
  }

  async function submit(paymentMethod: "earnings_balance" | "paystack" | "manual_eft_cash") {
    setBusy(paymentMethod);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/vendor/ad-campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          placement,
          templateType: template,
          durationCode: duration,
          headline: placement === "sponsored_listing" ? undefined : headline,
          subtext: placement === "sponsored_listing" ? undefined : subtext,
          ctaLabel: cta,
          imageUrl: placement === "sponsored_listing" ? undefined : imageUrl,
          accentColor: accent,
          targetType,
          targetItemId: targetType === "menu_item" ? targetItemId : null,
          categorySlug: placement === "sponsored_listing" ? categorySlug || null : null,
          paymentMethod,
        }),
      });
      const body = await response.json() as { redirectUrl?: string; error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not create campaign.");
      if (body.redirectUrl) {
        window.location.assign(body.redirectUrl);
        return;
      }
      setMessage(paymentMethod === "manual_eft_cash" ? "Campaign created. Contact admin to confirm payment." : "Campaign submitted for admin review.");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not create campaign.");
    } finally {
      setBusy("");
    }
  }

  return <section className="ad-builder">
    {error && <p role="alert" className="mb-4 rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]">{error}</p>}
    {message && <p role="status" className="mb-4 rounded-xl bg-[var(--success-bg)] p-3 text-sm text-[var(--success)]">{message}</p>}
    <div className="ad-builder-grid">
      <div className="ad-builder-form">
        <section className="ad-builder-section">
          <div className="ad-builder-step"><span>1</span><div><h2>Choose a placement</h2><p>Pick where your campaign appears in the customer app.</p></div></div>
          <div className="ad-placement-grid">{placements.map((item) => <button key={item.value} type="button" className={`ad-placement-card ${placement === item.value ? "is-selected" : ""}`} onClick={() => selectPlacement(item.value)}>
            <span className="ad-placement-icon" aria-hidden>{item.value === "hero_carousel" ? "◫" : item.value === "mid_banner" ? "▭" : item.value === "thin_strip" ? "━" : "◆"}</span>
            <span><strong>{item.label}</strong><small>{placementDescriptions[item.value]}</small></span>
            <i aria-hidden />
          </button>)}</div>
        </section>

        {placement !== "sponsored_listing" && <section className="ad-builder-section">
          <div className="ad-builder-step"><span>2</span><div><h2>Start with a design</h2><p>Choose a polished template, then make it yours.</p></div></div>
          <div className="ad-template-grid">{templates.map((item) => <button key={item.id} type="button" className={`ad-template-card ${template === item.templateType ? "is-selected" : ""}`} onClick={() => applyTemplate(item.id)}>
            <span className={`ad-template-thumb ad-template-thumb--${item.templateType}`} style={{ background: item.accentColor }}><i /><b>{item.templateType === "single_hook" ? "FLASH" : item.templateType === "two_liner" ? "SPECIAL" : "FEAST"}</b></span>
            <span><strong>{item.name}</strong><small>{item.headline}</small></span>
          </button>)}</div>
        </section>}

        {placement === "sponsored_listing" && <section className="ad-builder-section">
          <div className="ad-builder-step"><span>2</span><div><h2>Choose a category</h2><p>Your live store card will be pinned in matching results.</p></div></div>
          <label className="ad-field">Category slug<input className="field" value={categorySlug} onChange={(event) => setCategorySlug(event.target.value)} placeholder="e.g. kotas" /></label>
        </section>}

        {placement !== "sponsored_listing" && <section className="ad-builder-section">
          <div className="ad-builder-step"><span>3</span><div><h2>Create your creative</h2><p>Keep it short, clear and easy to read on mobile.</p></div></div>
          <div className="ad-field-grid">
            <label className="ad-field ad-field--full">Headline<span>{headline.length}/{template === "full_hero" ? 30 : template === "two_liner" ? 28 : 45}</span><input className="field" maxLength={template === "full_hero" ? 30 : template === "two_liner" ? 28 : 45} value={headline} onChange={(event) => setHeadline(event.target.value)} /></label>
            {template !== "single_hook" && <label className="ad-field ad-field--full">Subtext<span>{subtext.length}/{template === "full_hero" ? 50 : 65}</span><textarea className="field" maxLength={template === "full_hero" ? 50 : 65} value={subtext} onChange={(event) => setSubtext(event.target.value)} /></label>}
            <label className="ad-field">CTA label<input className="field" maxLength={30} value={cta} onChange={(event) => setCta(event.target.value)} /></label>
            <label className="ad-field ad-color-field">Accent color<span className="ad-color-control"><input type="color" value={accent} onChange={(event) => setAccent(event.target.value)} /><b>{accent.toUpperCase()}</b></span></label>
            <label className="ad-upload ad-field--full">Campaign image<span>JPEG, PNG or WebP · max 5 MB</span><input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => void uploadImage(event.target.files?.[0])} /><b>{busy === "upload" ? "Uploading…" : "Choose an image"}</b></label>
          </div>
        </section>}

        <section className="ad-builder-section">
          <div className="ad-builder-step"><span>4</span><div><h2>Choose a destination</h2><p>Send customers to your store or one exact menu item.</p></div></div>
          <div className="ad-target-grid">{(["store", "menu_item"] as const).map((value) => <button key={value} type="button" className={`ad-target-card ${targetType === value ? "is-selected" : ""}`} onClick={() => setTargetType(value)}><strong>{value === "store" ? "Your store" : "A menu item"}</strong><small>{value === "store" ? "Open your full menu" : "Link to a specific dish"}</small></button>)}</div>
          {targetType === "menu_item" && <label className="ad-field ad-field--full">Menu item<select className="field" value={targetItemId} onChange={(event) => setTargetItemId(event.target.value)}><option value="">Choose a menu item</option>{items.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
        </section>

        <section className="ad-builder-section">
          <div className="ad-builder-step"><span>5</span><div><h2>Choose duration</h2><p>Campaign time starts only after admin approval.</p></div></div>
          <div className="ad-duration-grid">{durations.map((item) => <button key={item.value} type="button" className={`ad-duration-card ${duration === item.value ? "is-selected" : ""}`} onClick={() => setDuration(item.value)}><strong>{item.label}</strong><small>{item.value === "24h" ? "Standard" : item.value === "48h" ? "Save R20" : item.value === "72h" ? "Save R45" : "Save R180"}</small></button>)}</div>
          <div className="ad-price-summary"><span>Total campaign price</span><strong>R{price.toFixed(2)}</strong>{savings && <small>{savings}</small>}</div>
        </section>
      </div>

      <aside className="ad-preview-panel">
        <div className="ad-preview-heading"><span>Live preview</span><small>Customer mobile app</small></div>
        <div className="ad-phone">
          <div className="ad-phone-status"><b>9:41</b><span>● ● ●</span></div>
          <div className="ad-phone-header"><strong>FreshMade</strong><small>Lebowakgomo</small></div>
          <div className="ad-phone-search">Search local food</div>
          <p className="ad-phone-label">Sponsored campaign</p>
          <AdPreview placement={placement} template={template} headline={headline} subtext={subtext} cta={cta} imageUrl={imageUrl} accent={accent} />
          <div className="ad-phone-skeleton"><i /><i /><i /></div>
        </div>
      </aside>
    </div>
    <section className="ad-checkout">
      <div><span>Available earnings</span><strong>R{available.toFixed(2)}</strong></div>
      <div className="ad-checkout-actions">
        <button type="button" className="btn btn-primary" disabled={Boolean(busy) || available < price || (targetType === "menu_item" && !targetItemId)} onClick={() => void submit("earnings_balance")}>{busy === "earnings_balance" ? "Paying…" : `Pay R${price.toFixed(2)} from Earnings`}</button>
        <button type="button" className="btn btn-secondary" disabled={Boolean(busy) || (targetType === "menu_item" && !targetItemId)} onClick={() => void submit("paystack")}>{busy === "paystack" ? "Opening…" : "Pay Online with Paystack"}</button>
        <button type="button" className="btn btn-secondary" disabled={Boolean(busy) || (targetType === "menu_item" && !targetItemId)} onClick={() => void submit("manual_eft_cash")}>{busy === "manual_eft_cash" ? "Creating…" : "Cash / Direct EFT"}</button>
      </div>
    </section>
    <section className="ad-campaign-list"><div className="ad-campaign-list-heading"><h2>Your campaigns</h2><span>{campaigns.length} total</span></div><div>{campaigns.map((campaign) => <article key={campaign.id} className="ad-campaign-row"><div><b>{campaign.placement.replaceAll("_", " ")}</b><p>{campaign.status.replaceAll("_", " ")} · {campaign.payment_method.replaceAll("_", " ")}</p></div><div><strong>R{Number(campaign.price).toFixed(2)}</strong><small>{campaign.impressions_count} views · {campaign.clicks_count} clicks</small>{campaign.status === "active" && <small>{countdown(campaign.expires_at)}</small>}</div></article>)}</div></section>
  </section>;
}
