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

  return <section>
    {error && <p role="alert" className="mb-4 rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]">{error}</p>}
    {message && <p role="status" className="mb-4 rounded-xl bg-[var(--success-bg)] p-3 text-sm text-[var(--success)]">{message}</p>}
    <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
      <div className="card space-y-5 p-5">
        <fieldset><legend className="font-bold">1. Choose placement</legend><div className="mt-3 grid gap-2 sm:grid-cols-2">{placements.map((item) => <button key={item.value} type="button" className={`btn ${placement === item.value ? "btn-primary" : "btn-secondary"}`} onClick={() => selectPlacement(item.value)}>{item.label}</button>)}</div></fieldset>
        {placement !== "sponsored_listing" && <fieldset><legend className="font-bold">2. Choose a starter template</legend><div className="mt-3 grid gap-2 sm:grid-cols-2">{templates.map((item) => <button key={item.id} type="button" className={`rounded-xl border p-3 text-left ${template === item.templateType ? "border-[var(--primary)]" : "border-[var(--border)]"}`} onClick={() => applyTemplate(item.id)}><b>{item.name}</b><small className="block text-[var(--text-2)]">{item.headline}</small></button>)}</div></fieldset>}
        {placement === "sponsored_listing" && <label className="block text-sm font-semibold">Food category slug<input className="field mt-1" value={categorySlug} onChange={(event) => setCategorySlug(event.target.value)} placeholder="e.g. kotas" /></label>}
        {placement !== "sponsored_listing" && <fieldset className="space-y-3"><legend className="font-bold">3. Campaign creative</legend>
          <label className="block text-sm font-semibold">Headline<input className="field mt-1" maxLength={template === "full_hero" ? 30 : template === "two_liner" ? 28 : 45} value={headline} onChange={(event) => setHeadline(event.target.value)} /></label>
          {template !== "single_hook" && <label className="block text-sm font-semibold">Subtext<textarea className="field mt-1" maxLength={template === "full_hero" ? 50 : 65} value={subtext} onChange={(event) => setSubtext(event.target.value)} /></label>}
          <label className="block text-sm font-semibold">CTA label<input className="field mt-1" maxLength={30} value={cta} onChange={(event) => setCta(event.target.value)} /></label>
          <label className="block text-sm font-semibold">Accent color<input className="field mt-1" type="color" value={accent} onChange={(event) => setAccent(event.target.value)} /></label>
          <label className="block text-sm font-semibold">Upload photo<input className="field mt-1" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => void uploadImage(event.target.files?.[0])} /></label>
        </fieldset>}
        <fieldset><legend className="font-bold">Destination</legend><div className="mt-3 grid gap-2 sm:grid-cols-2">{(["store", "menu_item"] as const).map((value) => <button key={value} type="button" className={`btn ${targetType === value ? "btn-primary" : "btn-secondary"}`} onClick={() => setTargetType(value)}>{value === "store" ? "Vendor store" : "Specific menu item"}</button>)}</div>{targetType === "menu_item" && <select className="field mt-3" value={targetItemId} onChange={(event) => setTargetItemId(event.target.value)}><option value="">Choose a menu item</option>{items.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>}</fieldset>
        <fieldset><legend className="font-bold">4. Duration</legend><div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">{durations.map((item) => <button key={item.value} type="button" className={`btn ${duration === item.value ? "btn-primary" : "btn-secondary"}`} onClick={() => setDuration(item.value)}>{item.label}</button>)}</div><p className="mt-3 text-2xl font-black">R{price.toFixed(2)} {savings && <small className="text-sm text-[var(--success)]">{savings}</small>}</p></fieldset>
      </div>
      <aside className="card h-fit p-4 lg:sticky lg:top-4"><h2 className="font-bold">Live mobile preview</h2><div className="mt-3 rounded-3xl bg-[#f5f3ec] p-3"><AdPreview placement={placement} template={template} headline={headline} subtext={subtext} cta={cta} imageUrl={imageUrl} accent={accent} /></div></aside>
    </div>
    <section className="card mt-5 p-5"><p className="text-sm text-[var(--text-2)]">Available earnings</p><strong className="text-2xl">R{available.toFixed(2)}</strong><div className="mt-4 grid gap-2 sm:grid-cols-3">
      <button type="button" className="btn btn-primary" disabled={Boolean(busy) || available < price || (targetType === "menu_item" && !targetItemId)} onClick={() => void submit("earnings_balance")}>{busy === "earnings_balance" ? "Paying…" : `Pay R${price.toFixed(2)} from Earnings`}</button>
      <button type="button" className="btn btn-secondary" disabled={Boolean(busy) || (targetType === "menu_item" && !targetItemId)} onClick={() => void submit("paystack")}>{busy === "paystack" ? "Opening…" : "Pay Online with Paystack"}</button>
      <button type="button" className="btn btn-secondary" disabled={Boolean(busy) || (targetType === "menu_item" && !targetItemId)} onClick={() => void submit("manual_eft_cash")}>{busy === "manual_eft_cash" ? "Creating…" : "Cash / Direct EFT to Admin"}</button>
    </div></section>
    <section className="mt-6"><h2 className="text-xl font-black">Your campaigns</h2><div className="mt-3 grid gap-3">{campaigns.map((campaign) => <article key={campaign.id} className="card p-4"><div className="flex flex-wrap justify-between gap-3"><div><b>{campaign.placement.replaceAll("_", " ")}</b><p className="text-sm text-[var(--text-2)]">{campaign.status.replaceAll("_", " ")} · {campaign.payment_method.replaceAll("_", " ")}</p></div><strong>R{Number(campaign.price).toFixed(2)}</strong></div><p className="mt-2 text-sm">{campaign.impressions_count} impressions · {campaign.clicks_count} clicks</p>{campaign.status === "active" && <p className="mt-1 text-xs text-[var(--text-2)]">{countdown(campaign.expires_at)}</p>}</article>)}</div></section>
  </section>;
}
