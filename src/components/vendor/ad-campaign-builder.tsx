"use client";

import Image from "next/image";
import { useEffect, useMemo, useRef, useState } from "react";
import { PromotionTemplateArt } from "@/components/promotion-template-art";
import {
  AD_CAMPAIGN_ACCENT_COLORS,
  AD_TEMPLATES,
  DEFAULT_AD_CAMPAIGN_ACCENT_COLOR,
  adCampaignHeadlineMaxLength,
  adCampaignPriceFromRateCents,
  normalizeAdCampaignAccentColor,
  type AdPlacement,
  type AdTemplateType,
} from "@/lib/ad-templates";
import { dominantAdImageAccentColor } from "@/lib/ad-image-color";
import { displayProductName } from "@/lib/product-display";
import { PromotionsManager } from "./promotions-manager";
import { ShopVisibilityBuilder } from "./shop-visibility-builder";

type Campaign = {
  id: string;
  placement: AdPlacement;
  template_type: AdTemplateType;
  duration_code: "24h" | "48h" | "72h" | "7d";
  duration_hours: number;
  price: number;
  headline: string | null;
  subtext: string | null;
  cta_label: string;
  image_url: string | null;
  accent_color: string;
  moderation_note: string | null;
  status: string;
  payment_method: string;
  impressions_count: number;
  clicks_count: number;
  expires_at: string | null;
};

type MenuItem = { id: string; name: string };
type View = "home" | "wizard" | "done" | "promotions";
type Tab = "campaigns" | "shop_visibility";
type PaymentMethod = "earnings_balance" | "paystack" | "manual_eft_cash";
type Draft = {
  placement: AdPlacement;
  templateType: AdTemplateType;
  templateId: string;
  headline: string;
  subtext: string;
  ctaLabel: string;
  accentColor: string;
  imageUrl: string;
  targetType: "store" | "menu_item";
  targetItemId: string;
  categorySlug: string;
  durationCode: "24h" | "48h" | "72h" | "7d";
  paymentMethod: PaymentMethod;
};

const placementOptions: { value: AdPlacement; label: string; description: string }[] = [
  { value: "hero_carousel", label: "Top hero carousel", description: "Large banner at the top of the customer home screen" },
  { value: "mid_banner", label: "Mid-page banner", description: "Featured banner between shop rows" },
  { value: "thin_strip", label: "Sponsored strip", description: "A compact message for timely offers" },
  { value: "featured_partner_spotlight", label: "Featured partner spotlight", description: "An exclusive spotlight block for a fixed period" },
];

const durations = [
  { value: "24h" as const, label: "24 hours", saving: "" },
  { value: "48h" as const, label: "48 hours", saving: "Save R20" },
  { value: "72h" as const, label: "72 hours", saving: "Save R45" },
  { value: "7d" as const, label: "7 days", saving: "Save R180" },
] as const;

const steps = ["Placement", "Design", "Creative", "Destination", "Duration", "Review and pay"];
const defaultCampaignTemplate = AD_TEMPLATES[0];

function blankDraft(): Draft {
  return {
    placement: defaultCampaignTemplate.placement,
    templateType: defaultCampaignTemplate.templateType,
    templateId: defaultCampaignTemplate.id,
    headline: defaultCampaignTemplate.headline,
    subtext: defaultCampaignTemplate.subtext,
    ctaLabel: defaultCampaignTemplate.ctaLabel,
    accentColor: DEFAULT_AD_CAMPAIGN_ACCENT_COLOR,
    imageUrl: defaultCampaignTemplate.imageUrl,
    targetType: "store",
    targetItemId: "",
    categorySlug: "",
    durationCode: "24h",
    paymentMethod: "paystack",
  };
}

function statusLabel(status: string) {
  if (status === "pending_payment") return "Payment pending";
  if (status === "pending_review") return "Awaiting admin approval";
  if (status === "active") return "Live";
  if (status === "paused") return "Paused";
  if (status === "expired") return "Expired";
  if (status === "rejected") return "Rejected";
  if (status === "removed") return "Removed";
  return status.replaceAll("_", " ");
}

function statusClass(status: string) {
  if (status === "active") return "is-live";
  if (status === "pending_review") return "is-review";
  return "is-pending";
}

async function readImageAccentColor(file: File) {
  const imageUrl = URL.createObjectURL(file);
  try {
    const image = new window.Image();
    image.src = imageUrl;
    await image.decode();

    const scale = Math.min(1, 48 / Math.max(image.naturalWidth, image.naturalHeight));
    const width = Math.max(1, Math.round(image.naturalWidth * scale));
    const height = Math.max(1, Math.round(image.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("This browser could not read the photo colours.");
    context.drawImage(image, 0, 0, width, height);
    return dominantAdImageAccentColor(context.getImageData(0, 0, width, height).data);
  } finally {
    URL.revokeObjectURL(imageUrl);
  }
}

function AdPreview({ draft }: { draft: Draft }) {
  const placement = draft.placement;
  const template = draft.templateType;
  const artTemplateType = template === "two_liner" || template === "single_hook" ? template : "full_hero";
  const placementLabel = placementOptions.find((item) => item.value === placement)?.label ?? "Featured campaign";
  const templateName = AD_TEMPLATES.find((item) => item.id === draft.templateId)?.name ?? "Your promotion";
  const headline = draft.headline || "Your headline";
  const subtext = draft.subtext || "Your offer details";

  let ad: React.ReactNode;
  if (placement === "sponsored_listing") {
    ad = <div className="cm-ad-sponsored-card" style={{ borderColor: draft.accentColor }}>
      <span className="cm-ad-sponsored-label">Sponsored</span>
      <strong>{headline}</strong>
      <small>{subtext}</small>
    </div>;
  } else {
    ad = <PromotionTemplateArt
      templateType={artTemplateType}
      name={templateName}
      headline={headline}
      subtext={artTemplateType === "single_hook" ? null : subtext}
      ctaLabel={draft.ctaLabel}
      accentColor={draft.accentColor}
      imageUrl={draft.imageUrl}
    />;
  }

  return <div className="ad-wizard-preview" style={{ "--ad-accent": draft.accentColor } as React.CSSProperties}>
    <div className="ad-wizard-preview-heading"><small>Promotion preview</small><span><i />{placementLabel}</span></div>
    <div className={placement === "sponsored_listing" ? "ad-wizard-preview-listing" : ""}>
      {ad}
    </div>
  </div>;
}

function PlacementIcon({ placement }: { placement: AdPlacement }) {
  return <span className={`ad-wizard-placement-icon ad-wizard-placement-icon--${placement}`} aria-hidden>
    <i /><i /><i />
  </span>;
}

export function AdCampaignBuilder() {
  const [view, setView] = useState<View>("home");
  const [tab, setTab] = useState<Tab>("campaigns");
  const [canManageCampaigns, setCanManageCampaigns] = useState<boolean | null>(null);
  const [step, setStep] = useState(0);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [available, setAvailable] = useState(0);
  const [availablePlacements, setAvailablePlacements] = useState<{ placement_type: AdPlacement; price_per_day_cents: number }[]>([]);
  const [draft, setDraft] = useState<Draft>(blankDraft);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [imageError, setImageError] = useState("");
  const wizardMainRef = useRef<HTMLElement>(null);

  async function load() {
    const capabilityResponse = await fetch("/api/vendor/capabilities", { cache: "no-store" });
    const capabilityBody = await capabilityResponse.json() as { canManageAdCampaigns?: boolean; error?: string };
    if (!capabilityResponse.ok) throw new Error(capabilityBody.error ?? "Could not verify campaign access.");
    if (typeof capabilityBody.canManageAdCampaigns !== "boolean") {
      throw new Error("Could not verify campaign access.");
    }
    setCanManageCampaigns(capabilityBody.canManageAdCampaigns);
    if (!capabilityBody.canManageAdCampaigns) {
      setTab("shop_visibility");
      return;
    }
    const [campaignResponse, menuResponse] = await Promise.all([
      fetch("/api/vendor/ad-campaigns", { cache: "no-store" }),
      fetch("/api/vendor/menu", { cache: "no-store" }),
    ]);
    const campaignBody = await campaignResponse.json() as {
      campaigns?: Campaign[];
      placements?: { placement_type: AdPlacement; price_per_day_cents: number }[];
      availableForRequest?: number;
      error?: string;
    };
    const menuBody = await menuResponse.json() as { products?: MenuItem[]; error?: string };
    if (!campaignResponse.ok || !menuResponse.ok) throw new Error(campaignBody.error ?? menuBody.error ?? "Could not load campaigns.");
    setCampaigns(campaignBody.campaigns ?? []);
    setAvailablePlacements(campaignBody.placements ?? []);
    setAvailable(Number(campaignBody.availableForRequest ?? 0));
    setItems(menuBody.products ?? []);
  }

  useEffect(() => {
    void load().catch((reason) => setError(reason instanceof Error ? reason.message : "Could not load campaigns."));
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const visibilityPayment = params.get("visibilityPayment");
    if (visibilityPayment === "cancelled") {
      window.history.replaceState({}, "", "/vendor/promotions");
      setMessage("Payment was cancelled. No shop visibility booking was confirmed.");
      return;
    }
    if (visibilityPayment === "verify") {
      const reference = params.get("reference");
      if (!reference) return;
      void (async () => {
        try {
          const response = await fetch("/api/vendor/shop-visibility/verify", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ reference }),
          });
          const body = await response.json() as { error?: string; status?: string };
          if (!response.ok) throw new Error(body.error ?? "Could not verify shop visibility payment.");
          window.history.replaceState({}, "", "/vendor/promotions");
          setMessage("Payment confirmed. Your booking is awaiting admin review.");
          window.dispatchEvent(new Event("fetcha:shop-visibility-updated"));
        } catch (reason) {
          setError(reason instanceof Error ? reason.message : "Could not verify shop visibility payment.");
        }
      })();
      return;
    }
    if (params.get("adPayment") === "cancelled") {
      window.history.replaceState({}, "", "/vendor/promotions");
      setMessage("Payment was cancelled. No payment was confirmed; you can create a campaign when you are ready.");
      return;
    }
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
        const body = await response.json() as { error?: string; status?: string };
        if (!response.ok) throw new Error(body.error ?? "Could not verify campaign payment.");
        window.history.replaceState({}, "", "/vendor/promotions");
        const successMessage = body.status === "active"
          ? "Payment confirmed. Your campaign is live now."
          : body.status === "pending_review"
            ? "Payment confirmed. Your campaign is awaiting admin approval before it appears in Eats."
            : "Payment confirmed. Your campaign status has been updated.";
        setMessage(successMessage);
        setError("");
        try {
          await load();
        } catch {
          setMessage(`${successMessage} The campaign list could not be refreshed yet.`);
        }
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "Could not verify campaign payment.");
      }
    })();
  }, []);

  const selectedRate = availablePlacements.find((placement) => placement.placement_type === draft.placement)?.price_per_day_cents ?? 0;
  const price = adCampaignPriceFromRateCents(selectedRate, draft.durationCode);
  const templates = useMemo(() => draft.placement === "featured_partner_spotlight"
    ? AD_TEMPLATES.filter((template) => template.templateType === "full_hero")
    : AD_TEMPLATES.filter((template) => template.placement === draft.placement), [draft.placement]);
  const selectedPlacement = placementOptions.find((placement) => placement.value === draft.placement)
    ?? placementOptions[0];
  const selectedDuration = durations.find((duration) => duration.value === draft.durationCode)!;
  const headlineMaxLength = adCampaignHeadlineMaxLength(draft.placement);
  const accentColors = AD_CAMPAIGN_ACCENT_COLORS.includes(draft.accentColor)
    ? AD_CAMPAIGN_ACCENT_COLORS
    : [...AD_CAMPAIGN_ACCENT_COLORS, draft.accentColor];
  const valid = step !== 2
    ? step !== 3
      ? true
      : (draft.targetType === "store" || Boolean(draft.targetItemId))
    : draft.headline.trim().length > 0;
  const canSubmit = draft.paymentMethod !== "earnings_balance" || available >= price;

  function updateDraft<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  function startCampaign() {
    if (!canManageCampaigns) return;
    setDraft(blankDraft());
    setStep(0);
    setError("");
    setMessage("");
    setImageError("");
    setView("wizard");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function selectPlacement(placement: AdPlacement) {
    const templateType: AdTemplateType = placement === "hero_carousel"
      ? "full_hero"
      : placement === "mid_banner"
        ? "two_liner"
        : placement === "thin_strip"
          ? "single_hook"
          : placement === "sponsored_listing" ? "store_card" : "full_hero";
    const template = AD_TEMPLATES.find((item) => item.placement === placement)
      ?? (placement === "featured_partner_spotlight" ? AD_TEMPLATES.find((item) => item.templateType === "full_hero") : undefined);
    setDraft((current) => ({
      ...current,
      placement,
      templateType,
      templateId: template?.id ?? "",
      headline: template?.headline ?? "",
      subtext: template?.subtext ?? "",
      ctaLabel: template?.ctaLabel ?? current.ctaLabel,
      accentColor: template?.accentColor ?? current.accentColor,
      imageUrl: template?.imageUrl ?? "",
    }));
  }

  function selectTemplate(templateId: string) {
    const template = AD_TEMPLATES.find((item) => item.id === templateId);
    setDraft((current) => ({
      ...current,
      templateId,
      templateType: template?.templateType ?? current.templateType,
      headline: template?.headline ?? "",
      subtext: template?.subtext ?? "",
      ctaLabel: template?.ctaLabel ?? "Order now",
      accentColor: template?.accentColor ?? current.accentColor,
      imageUrl: template?.imageUrl ?? "",
    }));
    setStep(2);
  }

  async function uploadImage(file: File | undefined) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setImageError("That file is over 5 MB. Choose a smaller photo.");
      return;
    }
    setBusy(true);
    setImageError("");
    try {
      const accentColor = draft.placement === "mid_banner" ? await readImageAccentColor(file) : undefined;
      const form = new FormData();
      form.set("image", file);
      const response = await fetch("/api/vendor/ad-campaigns/upload", { method: "POST", body: form });
      const body = await response.json() as { imageUrl?: string; error?: string };
      const imageUrl = body.imageUrl;
      if (!response.ok || !imageUrl) throw new Error(body.error ?? "Could not upload image.");
      setDraft((current) => ({ ...current, imageUrl, ...(accentColor ? { accentColor } : {}) }));
    } catch (reason) {
      setImageError(reason instanceof Error ? reason.message : "Could not upload image.");
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    if (!canSubmit) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/vendor/ad-campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          placement: draft.placement,
          templateType: draft.templateType,
          durationCode: draft.durationCode,
          headline: draft.placement === "sponsored_listing" ? undefined : draft.headline,
          subtext: draft.placement === "sponsored_listing" ? undefined : draft.subtext,
          ctaLabel: draft.ctaLabel,
          imageUrl: draft.placement === "sponsored_listing" ? undefined : draft.imageUrl,
          accentColor: draft.accentColor,
          targetType: draft.targetType,
          targetItemId: draft.targetType === "menu_item" ? draft.targetItemId : null,
          categorySlug: draft.placement === "sponsored_listing" ? draft.categorySlug || null : null,
          paymentMethod: draft.paymentMethod,
        }),
      });
      const body = await response.json() as { redirectUrl?: string; error?: string; campaign?: Campaign };
      if (!response.ok) throw new Error(body.error ?? "Could not create campaign.");
      if (body.redirectUrl) {
        window.location.assign(body.redirectUrl);
        return;
      }
      const successMessage = draft.paymentMethod === "earnings_balance"
        ? "Payment confirmed from your earnings balance. Your campaign is awaiting admin review."
        : "Campaign submitted. It will go live after an admin confirms your Cash/EFT payment.";
      setMessage(successMessage);
      setView("done");
      try {
        await load();
      } catch {
        setMessage(`${successMessage} Your campaign was saved successfully, but the campaign list could not be refreshed.`);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not create campaign.");
      wizardMainRef.current?.scrollTo({ top: 0, behavior: "smooth" });
    } finally {
      setBusy(false);
    }
  }

  function next() {
    if (!valid) return;
    if (step < 5) {
      setStep((current) => current + 1);
      if (wizardMainRef.current) wizardMainRef.current.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    void submit();
  }

  function back() {
    if (step > 0) {
      setStep((current) => current - 1);
      if (wizardMainRef.current) wizardMainRef.current.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    setView("home");
  }

  function stepHeading(title: string, description: string) {
    return <><div className="ad-wizard-step-label">Step {step + 1} of 6</div><h1>{title}</h1><p className="ad-wizard-subtitle">{description}</p></>;
  }

  function renderStep() {
    if (step === 0) return <>
      {stepHeading("Where should it appear?", "Pick where customers will see your campaign.")}
      <div className="ad-wizard-options">{placementOptions.filter((option) => availablePlacements.some((placement) => placement.placement_type === option.value)).map((placement) => {
        const rate = availablePlacements.find((item) => item.placement_type === placement.value)?.price_per_day_cents ?? 0;
        return <button key={placement.value} type="button" role="radio" aria-checked={draft.placement === placement.value} className="ad-wizard-option" onClick={() => selectPlacement(placement.value)}>
        <PlacementIcon placement={placement.value} />
        <span><b>{placement.label}</b><small>{placement.description}</small></span>
        <span className="ad-wizard-option-price">from R{(rate / 100).toFixed(2)}<small>per day</small></span>
      </button>;
      })}{availablePlacements.length === 0 && <p className="ad-wizard-note">Campaign placements are not available yet. Please check back later.</p>}</div>
    </>;
    if (step === 1) return <>
      {stepHeading("Choose a starting point", "Pick a template. You can change every word next.")}
      <div className="ad-wizard-template-grid">{templates.map((template) => <button key={template.id} type="button" role="radio" aria-checked={draft.templateId === template.id} onClick={() => selectTemplate(template.id)}>
        <PromotionTemplateArt
          templateType={template.templateType}
          name={template.name}
          headline={template.headline}
          subtext={template.subtext}
          ctaLabel={template.ctaLabel}
          accentColor={template.accentColor}
          imageUrl={template.imageUrl}
        />
      </button>)}</div>
      <button type="button" className="ad-wizard-secondary" onClick={() => {
        setDraft((current) => ({ ...current, templateId: "", headline: "", subtext: "" }));
        setStep(2);
      }}>Start from scratch</button>
    </>;
    if (step === 2) return <>
      {stepHeading("Write your ad", "Keep it short. Most people read it on a small screen.")}
      <label className="ad-wizard-field"><span>Headline <small>{draft.headline.length}/{headlineMaxLength}</small></span><input className="ad-wizard-input" maxLength={headlineMaxLength} value={draft.headline} placeholder="Weekend Kota Feast" onChange={(event) => updateDraft("headline", event.target.value)} /></label>
      {draft.templateType !== "single_hook" && <label className="ad-wizard-field"><span>Subtext <small>{draft.subtext.length}/{draft.templateType === "full_hero" ? 50 : 65}</small></span><input className="ad-wizard-input" maxLength={draft.templateType === "full_hero" ? 50 : 65} value={draft.subtext} placeholder="Feed the whole family for less" onChange={(event) => updateDraft("subtext", event.target.value)} /></label>}
      <label className="ad-wizard-field"><span>Button text</span><select className="ad-wizard-input" value={draft.ctaLabel} onChange={(event) => updateDraft("ctaLabel", event.target.value)}><option>Order now</option><option>View menu</option><option>Get the deal</option></select></label>
      <fieldset className="ad-wizard-field"><legend>Colour</legend><div className="ad-wizard-colors">{accentColors.map((color) => <button key={color} type="button" aria-label={color} aria-pressed={draft.accentColor === color} style={{ background: color }} onClick={() => updateDraft("accentColor", color)} />)}</div>{draft.placement === "mid_banner" && <small>We’ll match the gradient to your photo when you upload it. Choose a swatch to override.</small>}</fieldset>
      <label className="ad-wizard-upload"><span className="ad-wizard-upload-image" style={{ backgroundImage: draft.imageUrl ? `url("${draft.imageUrl}")` : undefined }} /><span><b>{draft.imageUrl ? "Change photo" : "Add a photo"}</b><small>JPEG, PNG or WebP, up to 5 MB</small></span><input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; void uploadImage(file); }} /></label>
      {imageError && <p className="ad-wizard-error" role="alert">{imageError}</p>}
    </>;
    if (step === 3) return <>
      {stepHeading("Where should it send people?", "Customers land here when they tap your ad.")}
      <div className="ad-wizard-options">
        <button type="button" role="radio" aria-checked={draft.targetType === "store"} className="ad-wizard-option" onClick={() => updateDraft("targetType", "store")}><span className="ad-wizard-radio" /><span><b>Your store</b><small>Opens your full menu</small></span></button>
        <button type="button" role="radio" aria-checked={draft.targetType === "menu_item"} className="ad-wizard-option" onClick={() => updateDraft("targetType", "menu_item")}><span className="ad-wizard-radio" /><span><b>One menu item</b><small>Opens a specific dish</small></span></button>
      </div>
      {draft.targetType === "menu_item" && <label className="ad-wizard-field"><span>Menu item</span><select className="ad-wizard-input" value={draft.targetItemId} onChange={(event) => updateDraft("targetItemId", event.target.value)}><option value="">Choose a menu item</option>{items.map((item) => <option key={item.id} value={item.id}>{displayProductName(item.name)}</option>)}</select></label>}
      {draft.placement === "sponsored_listing" && <label className="ad-wizard-field"><span>Category slug <small>Optional</small></span><input className="ad-wizard-input" maxLength={80} value={draft.categorySlug} onChange={(event) => updateDraft("categorySlug", event.target.value)} placeholder="e.g. kotas" /></label>}
    </>;
    if (step === 4) return <>
      {stepHeading("How long should it run?", "The clock starts when payment is confirmed.")}
      <div className="ad-wizard-options">{durations.map((duration) => <button key={duration.value} type="button" role="radio" aria-checked={draft.durationCode === duration.value} className="ad-wizard-option" onClick={() => updateDraft("durationCode", duration.value)}>
        <span className="ad-wizard-radio" /><span><b>{duration.label}</b><small>{duration.saving || "Standard rate"}</small></span><strong>R{adCampaignPriceFromRateCents(selectedRate, duration.value).toFixed(2)}</strong>
      </button>)}</div>
    </>;
    return <>
      {stepHeading("Review and pay", "Check everything, then choose how to pay.")}
      <div className="ad-wizard-summary">
        <div><span>Placement</span><b>{selectedPlacement.label}<button type="button" onClick={() => setStep(0)}>Edit</button></b></div>
        <div><span>Headline</span><b>{draft.headline || "No headline"}<button type="button" onClick={() => setStep(2)}>Edit</button></b></div>
        <div><span>Opens</span><b>{draft.targetType === "store" ? "Your store" : items.find((item) => item.id === draft.targetItemId)?.name ?? "Choose a menu item"}<button type="button" onClick={() => setStep(3)}>Edit</button></b></div>
        <div><span>Duration</span><b>{selectedDuration.label}<button type="button" onClick={() => setStep(4)}>Edit</button></b></div>
        <div><span>Total</span><b className="ad-wizard-total">R{price.toFixed(2)}</b></div>
      </div>
      <h2 className="ad-wizard-pay-heading">Pay with</h2>
      <div className="ad-wizard-options">
        <button type="button" role="radio" aria-checked={draft.paymentMethod === "earnings_balance"} disabled={available < price} className="ad-wizard-option" onClick={() => updateDraft("paymentMethod", "earnings_balance")}><span className="ad-wizard-radio" /><span><b>Your earnings</b><small>{available < price ? `Balance R${available.toFixed(2)} · not enough` : `Balance R${available.toFixed(2)}`}</small></span></button>
        <button type="button" role="radio" aria-checked={draft.paymentMethod === "paystack"} className="ad-wizard-option" onClick={() => updateDraft("paymentMethod", "paystack")}><span className="ad-wizard-radio" /><span><b>Card or online</b><small>Secure payment with Paystack</small></span></button>
        <button type="button" role="radio" aria-checked={draft.paymentMethod === "manual_eft_cash"} className="ad-wizard-option" onClick={() => updateDraft("paymentMethod", "manual_eft_cash")}><span className="ad-wizard-radio" /><span><b>Cash or direct EFT</b><small>We approve once your payment clears</small></span></button>
      </div>
      <p className="ad-wizard-note">{draft.paymentMethod === "manual_eft_cash"
        ? "Your campaign goes live as soon as an admin confirms receipt of your Cash/EFT payment."
        : "Your campaign goes live automatically as soon as your payment is confirmed."} Time only starts counting once it is live.</p>
    </>;
  }

  if (view === "wizard") {
    const nextLabel = step === 5
      ? draft.paymentMethod === "paystack" ? `Pay R${price.toFixed(2)}` : "Submit for approval"
      : "Continue";
    return <section className="ad-wizard-shell">
      <header className="ad-wizard-header"><button type="button" aria-label="Back" onClick={back}>←</button><b>New campaign</b><button type="button" aria-label="Close" onClick={() => setView("home")}>×</button></header>
      <div className="ad-wizard-progress" aria-hidden>{steps.map((_, index) => <i key={index} className={index <= step ? "is-active" : ""} />)}</div>
      <main ref={wizardMainRef} className="ad-wizard-main">
        {error && <p className="ad-wizard-error" role="alert">{error}</p>}
        <AdPreview draft={draft} />
        {renderStep()}
      </main>
      <footer className="ad-wizard-footer"><div><small>Total</small><strong>R{price.toFixed(2)}</strong></div><button type="button" disabled={!valid || !canSubmit || busy} onClick={next}>{busy ? "Submitting…" : nextLabel}</button></footer>
    </section>;
  }

  if (view === "done") return <section className="ad-wizard-done">
    <div className="ad-wizard-done-icon">✓</div>
    <h1>Campaign submitted</h1>
    <p role="status">{message}</p>
    <button type="button" onClick={() => setView("home")}>Back to campaigns</button>
  </section>;

  if (view === "promotions") return <section className="ad-campaign-home">
    <button type="button" className="ad-wizard-secondary" onClick={() => setView("home")}>← Back to campaigns</button>
    <PromotionsManager />
  </section>;

  if (canManageCampaigns === null) return <section className="ad-campaign-home">
    <h1>Ads and promotions</h1>
    {error ? <p className="ad-wizard-error" role="alert">{error}</p> : <p role="status">Loading vendor access…</p>}
  </section>;

  if (!canManageCampaigns) return <section className="ad-campaign-home">
    <h1>Shop visibility</h1>
    <p className="ad-campaign-intro">Promote your shop or products to nearby customers.</p>
    <ShopVisibilityBuilder />
  </section>;

  return <section className="ad-campaign-home">
    <h1>Ads and promotions</h1>
    <p className="ad-campaign-intro">Paid campaigns appear in Eats after payment and admin approval. Discount promotions only change menu pricing; they do not create homepage banners.</p>
    {error && <p className="ad-wizard-error" role="alert">{error}</p>}
    {message && <p className="ad-wizard-success" role="status">{message}</p>}
    <div className="ad-campaign-balance"><span>Available earnings</span><strong>R{available.toFixed(2)}</strong></div>
    <div className="ad-campaign-tabs" role="tablist" aria-label="Ads and promotions">
      <button type="button" role="tab" aria-selected={tab === "campaigns"} onClick={() => setTab("campaigns")}>Campaigns</button>
      <button type="button" role="tab" aria-selected={tab === "shop_visibility"} onClick={() => setTab("shop_visibility")}>Shop visibility</button>
    </div>
    <button type="button" className="ad-wizard-secondary" onClick={() => setView("promotions")}>Manage discount codes</button>
    {tab === "campaigns" ? <>
      <div className="ad-campaign-heading"><h2>{campaigns.length} campaigns</h2><button type="button" onClick={startCampaign}>Create campaign</button></div>
      {campaigns.length ? <div className="ad-campaign-list-clean">{campaigns.map((campaign) => <article key={campaign.id}>
        <div className="ad-campaign-thumb" style={{ backgroundColor: normalizeAdCampaignAccentColor(campaign.accent_color) }}>
          {campaign.image_url && <Image src={campaign.image_url} alt="" width={160} height={100} unoptimized />}
          <span>{campaign.placement.replaceAll("_", " ")}</span>
        </div>
        <div className="ad-campaign-copy"><b>{campaign.headline || campaign.placement.replaceAll("_", " ")}</b><span>{campaign.placement.replaceAll("_", " ")} · {campaign.duration_hours} hours</span><small className={statusClass(campaign.status)}>{statusLabel(campaign.status)}</small>{campaign.moderation_note && <small className="ad-campaign-moderation-note">Admin note: {campaign.moderation_note}</small>}</div>
        <div className="ad-campaign-stats"><strong>R{Number(campaign.price).toFixed(2)}</strong><span>{campaign.impressions_count} views · {campaign.clicks_count} clicks</span></div>
      </article>)}</div> : <div className="ad-campaign-empty"><h3>No campaigns yet</h3><p>Create your first campaign to reach more local customers.</p><button type="button" onClick={startCampaign}>Create campaign</button></div>}
    </> : <ShopVisibilityBuilder />}
  </section>;
}
