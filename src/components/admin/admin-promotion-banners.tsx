"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Loader } from "@/components/ui/loader";
import { AD_TEMPLATES } from "@/lib/ad-templates";
import {
  PROMOTION_BANNER_GROUPS,
  PROMOTION_BANNER_TEMPLATES,
  type PromotionBannerCampaign,
  type PromotionBannerMode,
  type PromotionBannerTemplateKey,
} from "@/lib/promotion-banner-templates";

type BannerDraft = {
  bannerMode: PromotionBannerMode;
  templateKey: PromotionBannerTemplateKey;
  eyebrow: string;
  title: string;
  description: string;
  ctaLabel: string;
  href: string;
  durationKind: "hours" | "days" | "indefinite" | "keep";
  durationValue: string;
};

function templateDraft(templateKey: PromotionBannerTemplateKey): BannerDraft {
  const template = PROMOTION_BANNER_TEMPLATES.find((item) => item.key === templateKey);
  if (!template) throw new Error("The selected promotion banner template is unavailable.");
  return {
    bannerMode: "template",
    templateKey,
    eyebrow: template.eyebrow,
    title: template.title,
    description: template.description,
    ctaLabel: template.ctaLabel,
    href: template.href,
    durationKind: "days",
    durationValue: "7",
  };
}

function campaignDraft(campaign: PromotionBannerCampaign): BannerDraft {
  return {
    bannerMode: campaign.bannerMode,
    templateKey: campaign.templateKey,
    eyebrow: campaign.eyebrow,
    title: campaign.title,
    description: campaign.description,
    ctaLabel: campaign.ctaLabel,
    href: campaign.href,
    durationKind: "keep",
    durationValue: "",
  };
}

function campaignStatus(campaign: PromotionBannerCampaign) {
  if (!campaign.isActive) return "Paused";
  if (Date.parse(campaign.startsAt) > Date.now()) return "Scheduled";
  if (campaign.endsAt && Date.parse(campaign.endsAt) <= Date.now()) return "Expired";
  return "Live";
}

function formatEndDate(value: string | null) {
  if (!value) return "No end date";
  return new Date(value).toLocaleString();
}

export function AdminPromotionBanners() {
  const [banners, setBanners] = useState<PromotionBannerCampaign[]>([]);
  const [draft, setDraft] = useState<BannerDraft | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [selectedImage, setSelectedImage] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [selectedImageUrl, setSelectedImageUrl] = useState<string | null>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const editorRef = useRef<HTMLFormElement>(null);
  const editorTemplateKey = draft?.templateKey;

  useEffect(() => {
    if (!selectedImage) {
      setSelectedImageUrl(null);
      return;
    }
    const url = URL.createObjectURL(selectedImage);
    setSelectedImageUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [selectedImage]);

  useEffect(() => {
    if (!editorTemplateKey) return;
    editorRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [editorTemplateKey, editingId]);

  const load = useCallback(async () => {
    const response = await fetch("/api/admin/promotion-banners", { cache: "no-store" });
    const body = await response.json() as { banners?: PromotionBannerCampaign[]; error?: string };
    if (!response.ok) throw new Error(body.error ?? "Could not load promotional banners.");
    setBanners(body.banners ?? []);
  }, []);

  useEffect(() => {
    void load()
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not load promotional banners."))
      .finally(() => setLoading(false));
  }, [load]);

  const openTemplate = (templateKey: PromotionBannerTemplateKey) => {
    setDraft(templateDraft(templateKey));
    setEditingId(null);
    setSelectedImage(null);
    setError("");
    setMessage("");
  };

  const openCampaign = (campaign: PromotionBannerCampaign) => {
    setDraft(campaignDraft(campaign));
    setEditingId(campaign.id);
    setSelectedImage(null);
    setError("");
    setMessage("");
  };

  const closeEditor = () => {
    setDraft(null);
    setEditingId(null);
    setSelectedImage(null);
    if (imageInput.current) imageInput.current.value = "";
  };

  function updateDraft<Key extends keyof BannerDraft>(key: Key, value: BannerDraft[Key]) {
    setDraft((current) => current ? { ...current, [key]: value } : current);
  }

  const editingCampaign = editingId ? banners.find((campaign) => campaign.id === editingId) : null;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || saving) return;
    if (draft.bannerMode === "image" && !selectedImage && editingCampaign?.bannerMode !== "image") {
      setError("Choose a predesigned banner image before publishing image-only mode.");
      return;
    }
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const form = new FormData();
      form.set("bannerMode", draft.bannerMode);
      form.set("templateKey", draft.templateKey);
      form.set("eyebrow", draft.eyebrow);
      form.set("title", draft.title);
      form.set("description", draft.description);
      form.set("ctaLabel", draft.ctaLabel);
      form.set("href", draft.href);
      form.set("durationKind", draft.durationKind);
      form.set("durationValue", draft.durationValue);
      if (selectedImage) form.set("image", selectedImage);
      const response = await fetch(editingId ? `/api/admin/promotion-banners/${editingId}` : "/api/admin/promotion-banners", {
        method: editingId ? "PATCH" : "POST",
        body: form,
      });
      const body = await response.json() as { error?: string; warning?: string | null };
      if (!response.ok) throw new Error(body.error ?? "Could not save this banner.");
      await load();
      closeEditor();
      setMessage(body.warning ?? (editingId ? "Banner updated and published." : "Banner added and published."));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save this banner.");
    } finally {
      setSaving(false);
    }
  }

  async function toggle(campaign: PromotionBannerCampaign) {
    setBusyId(campaign.id);
    setError("");
    setMessage("");
    try {
      const response = await fetch(`/api/admin/promotion-banners/${campaign.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: !campaign.isActive }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not change the banner status.");
      await load();
      setMessage(campaign.isActive ? "Banner paused." : "Banner is live.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not change the banner status.");
    } finally {
      setBusyId("");
    }
  }

  async function remove(campaign: PromotionBannerCampaign) {
    if (!window.confirm(`Delete “${campaign.title}” and its uploaded image?`)) return;
    setBusyId(campaign.id);
    setError("");
    setMessage("");
    try {
      const response = await fetch(`/api/admin/promotion-banners/${campaign.id}`, { method: "DELETE" });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not delete the banner.");
      if (editingId === campaign.id) closeEditor();
      await load();
      setMessage("Banner and its stored image were deleted.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not delete the banner.");
    } finally {
      setBusyId("");
    }
  }

  async function move(groupKey: PromotionBannerCampaign["groupKey"], campaignIndex: number, direction: -1 | 1) {
    if (busyId) return;
    const groupBanners = banners.filter((campaign) => campaign.groupKey === groupKey);
    const destination = campaignIndex + direction;
    if (destination < 0 || destination >= groupBanners.length) return;
    [groupBanners[campaignIndex], groupBanners[destination]] = [groupBanners[destination], groupBanners[campaignIndex]];
    const reordered = PROMOTION_BANNER_GROUPS.flatMap((item) => (
      item.key === groupKey
        ? groupBanners
        : banners.filter((campaign) => campaign.groupKey === item.key)
    ));
    setBanners(reordered);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/promotion-banners", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ order: reordered.map((campaign) => campaign.id) }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not save the banner order.");
      setMessage("Carousel order saved.");
    } catch (reason) {
      await load();
      setError(reason instanceof Error ? reason.message : "Could not save the banner order.");
    }
  }

  const previewTemplate = draft
    ? PROMOTION_BANNER_TEMPLATES.find((item) => item.key === draft.templateKey)
    : null;
  const adTemplate = draft
    ? AD_TEMPLATES.find((item) => item.id === draft.templateKey)
    : null;
  const previewImage = selectedImageUrl
    ?? (draft?.bannerMode === "image"
      ? editingCampaign?.bannerMode === "image" ? editingCampaign.imageUrl : null
      : editingCampaign?.imageUrl ?? previewTemplate?.imageUrl);

  return <div className="admin-promo-manager">
    {error && <p className="admin-promo-alert is-error" role="alert">{error}</p>}
    {message && <p className="admin-promo-alert is-success" role="status">{message}</p>}

    {draft && <form ref={editorRef} className="admin-promo-editor card" onSubmit={(event) => void save(event)}>
      <div className="admin-promo-editor-heading">
        <div>
          <p className="admin-eyebrow">{editingId ? "EDIT CAMPAIGN" : "NEW CAMPAIGN"}</p>
          <h2>{editingId ? "Edit live banner" : draft.bannerMode === "image" ? "Set up image banner" : "Preview your template"}</h2>
        </div>
        <button className="btn btn-secondary" type="button" onClick={closeEditor}>Close</button>
      </div>

      <fieldset className="admin-promo-design-mode">
        <legend>Banner design</legend>
        <div>
          <button type="button" className={draft.bannerMode === "template" ? "is-active" : ""} aria-pressed={draft.bannerMode === "template"} onClick={() => updateDraft("bannerMode", "template")}>
            Build with template
          </button>
          <button type="button" className={draft.bannerMode === "image" ? "is-active" : ""} aria-pressed={draft.bannerMode === "image"} onClick={() => updateDraft("bannerMode", "image")}>
            Use banner image
          </button>
        </div>
        <p>{draft.bannerMode === "image" ? "Your predesigned image fills the entire banner. No text or buttons are layered over it." : "Customize the text and image in the selected template."}</p>
      </fieldset>

      {draft.bannerMode === "image"
        ? <div className="admin-promo-image-banner-preview">
          {previewImage
            ? <Image src={previewImage} alt="" fill sizes="(max-width: 700px) 100vw, 900px" unoptimized />
            : <span>Choose a predesigned banner image</span>}
          <button type="button" onClick={() => imageInput.current?.click()}>{previewImage ? "Replace image" : "Choose image"}</button>
        </div>
        : adTemplate
        ? <div className={`admin-promo-ad-preview admin-promo-ad-preview--${adTemplate.templateType} admin-promo-ad-preview--${adTemplate.id}`}>
          <button
            className="admin-promo-ad-image-picker"
            type="button"
            aria-label="Choose a replacement banner image"
            onClick={() => imageInput.current?.click()}
          >
            {previewImage && <Image src={previewImage} alt="" width={1200} height={600} unoptimized />}
            <span>Replace image</span>
          </button>
          <div className="admin-promo-ad-copy">
            {adTemplate.templateType !== "single_hook" && <input aria-label="Banner eyebrow text" className="admin-promo-inline admin-promo-inline-eyebrow" value={draft.eyebrow} maxLength={100} onChange={(event) => updateDraft("eyebrow", event.target.value)} />}
            <textarea aria-label="Banner headline" className="admin-promo-inline admin-promo-inline-title" rows={2} value={draft.title} maxLength={120} onChange={(event) => updateDraft("title", event.target.value)} />
            {adTemplate.templateType !== "single_hook" && <textarea aria-label="Banner description" className="admin-promo-inline admin-promo-inline-description" rows={2} value={draft.description} maxLength={240} onChange={(event) => updateDraft("description", event.target.value)} />}
            <span className="admin-promo-ad-cta">
              <input aria-label="Button text" className="admin-promo-inline admin-promo-inline-cta" value={draft.ctaLabel} maxLength={40} onChange={(event) => updateDraft("ctaLabel", event.target.value)} />
              <span aria-hidden>→</span>
            </span>
          </div>
        </div>
        : <div className={`admin-promo-preview admin-promo-preview--${draft.templateKey}`}>
          <div className="admin-promo-preview-copy">
            <input aria-label="Banner eyebrow text" className="admin-promo-inline admin-promo-inline-eyebrow" value={draft.eyebrow} maxLength={100} onChange={(event) => updateDraft("eyebrow", event.target.value)} />
            <textarea aria-label="Banner headline" className="admin-promo-inline admin-promo-inline-title" rows={2} value={draft.title} maxLength={120} onChange={(event) => updateDraft("title", event.target.value)} />
            <textarea aria-label="Banner description" className="admin-promo-inline admin-promo-inline-description" rows={2} value={draft.description} maxLength={240} onChange={(event) => updateDraft("description", event.target.value)} />
            <span className="admin-promo-preview-cta">
              <input aria-label="Button text" className="admin-promo-inline admin-promo-inline-cta" value={draft.ctaLabel} maxLength={40} onChange={(event) => updateDraft("ctaLabel", event.target.value)} />
              <span aria-hidden>→</span>
            </span>
          </div>
          <button
            className="admin-promo-image-picker"
            type="button"
            aria-label="Choose a replacement banner image"
            onClick={() => imageInput.current?.click()}
          >
            {previewImage && <Image src={previewImage} alt="" width={148} height={148} unoptimized />}
            <span>Replace image</span>
          </button>
        </div>}
        <input
          ref={imageInput}
          className="admin-promo-file-input"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={(event) => {
            setSelectedImage(event.target.files?.[0] ?? null);
            setError("");
          }}
        />

      <div className="admin-promo-editor-fields">
        {draft.bannerMode === "image" && <label>Campaign title (admin only)
          <input className="field" required maxLength={120} value={draft.title} onChange={(event) => updateDraft("title", event.target.value)} placeholder="e.g. Summer weekend banner" />
        </label>}
        <label>Button destination
          <input className="field" required maxLength={500} value={draft.href} onChange={(event) => updateDraft("href", event.target.value)} placeholder="#market-results or https://example.com" />
        </label>
        <fieldset className="admin-promo-duration">
          <legend>Campaign duration</legend>
          <select className="field" value={draft.durationKind} onChange={(event) => updateDraft("durationKind", event.target.value as BannerDraft["durationKind"])}>
            {editingId && <option value="keep">Keep current end time</option>}
            <option value="hours">Hours</option>
            <option value="days">Days</option>
            <option value="indefinite">Indefinite</option>
          </select>
          {(draft.durationKind === "hours" || draft.durationKind === "days") && <input
            className="field"
            aria-label={`Duration in ${draft.durationKind}`}
            type="number"
            min="1"
            max="8760"
            required
            value={draft.durationValue}
            onChange={(event) => updateDraft("durationValue", event.target.value)}
          />}
        </fieldset>
        <p className="admin-promo-inline-help">{draft.bannerMode === "image"
          ? "Upload a predesigned banner image. The customer-facing banner will show only your image; the campaign title is for admins."
          : "Click the preview text to edit it in place. Click the image to choose a replacement. Changes publish automatically when saved."}</p>
      </div>
      <div className="admin-promo-editor-actions">
        <button className="btn btn-secondary" type="button" onClick={closeEditor}>Cancel</button>
        <button className="btn btn-primary" type="submit" disabled={saving} aria-busy={saving}>{saving ? "Publishing…" : editingId ? "Save and publish" : "Create campaign"}</button>
      </div>
    </form>}

    <div className="admin-promo-section-heading">
      <div><p className="admin-eyebrow">HOMEPAGE</p><h2>Campaign groups</h2></div>
      <span>{banners.filter((campaign) => campaignStatus(campaign) === "Live").length} live</span>
    </div>
    {PROMOTION_BANNER_GROUPS.map((group) => {
      const templates = PROMOTION_BANNER_TEMPLATES.filter((template) => template.groupKey === group.key);
      const groupBanners = banners.filter((campaign) => campaign.groupKey === group.key);
      return <section className="admin-promo-group" key={group.key}>
        <div className="admin-promo-section-heading">
          <div><p className="admin-eyebrow">CAMPAIGN TYPE</p><h2>{group.label}</h2></div>
          <span>{groupBanners.length} campaigns</span>
        </div>
        {templates.length > 0
          ? <div className="admin-promo-templates">{templates.map((template) => {
            const adTemplate = AD_TEMPLATES.find((item) => item.id === template.key);
            return <button
              key={template.key}
              type="button"
              className={`admin-promo-template admin-promo-template--${template.key}`}
              onClick={() => openTemplate(template.key)}
            >
              {adTemplate
                ? <span className={`admin-promo-template-art admin-promo-template-art--${adTemplate.templateType} admin-promo-template-art--${adTemplate.id}`}>
                  <Image src={adTemplate.imageUrl} alt="" width={600} height={300} unoptimized />
                  <span className="admin-promo-template-art-copy">
                    <em>{adTemplate.name}</em>
                    <b>{adTemplate.headline}</b>
                    {adTemplate.subtext && <small>{adTemplate.subtext}</small>}
                    <i>{adTemplate.ctaLabel}</i>
                  </span>
                </span>
                : <>
                  <span className="admin-promo-template-label">REUSABLE TEMPLATE</span>
                  <strong>{template.title}</strong>
                  <span>{template.description}</span>
                </>}
              <span className="admin-promo-template-action">Preview and create <b aria-hidden>→</b></span>
            </button>;
          })}</div>
          : <p className="card admin-promo-empty">No templates yet. This group is ready for future campaign designs.</p>}
        {loading ? <div className="card p-5"><Loader size={48} label="Loading campaigns…" className="fm-loader--block" /></div> : groupBanners.length > 0
          ? <div className="admin-promo-list">{groupBanners.map((campaign, index) => <article className="admin-promo-campaign card" key={campaign.id}>
            <div className={`admin-promo-campaign-image admin-promo-campaign-image--${campaign.templateKey}`}>
              <Image src={campaign.imageUrl} alt="" width={116} height={116} unoptimized />
            </div>
            <div className="admin-promo-campaign-copy">
              <div className="admin-promo-campaign-title">
                <span className={`admin-promo-status admin-promo-status--${campaignStatus(campaign).toLowerCase()}`}>{campaignStatus(campaign)}</span>
                <span>{campaign.bannerMode === "image" ? "Image banner" : `${campaign.templateKey} template`}</span>
              </div>
              <h3>{campaign.title}</h3>
              {campaign.bannerMode !== "image" && <p>{campaign.eyebrow} · {campaign.description}</p>}
              <small>{campaign.endsAt && Date.parse(campaign.endsAt) <= Date.now() ? "Ended" : "Ends"}: {formatEndDate(campaign.endsAt)}</small>
            </div>
            <div className="admin-promo-campaign-actions">
              <button type="button" className="btn btn-light" aria-label={`Move ${campaign.title} up`} disabled={index === 0 || Boolean(busyId)} onClick={() => void move(group.key, index, -1)}>↑</button>
              <button type="button" className="btn btn-light" aria-label={`Move ${campaign.title} down`} disabled={index === groupBanners.length - 1 || Boolean(busyId)} onClick={() => void move(group.key, index, 1)}>↓</button>
              <button type="button" className="btn btn-secondary" onClick={() => openCampaign(campaign)}>Edit</button>
              <button type="button" className="btn btn-secondary" disabled={busyId === campaign.id} onClick={() => void toggle(campaign)}>{busyId === campaign.id ? "Saving…" : campaign.isActive ? "Pause" : "Resume"}</button>
              <button type="button" className="btn btn-danger" disabled={busyId === campaign.id} onClick={() => void remove(campaign)}>Delete</button>
            </div>
          </article>)}</div>
          : <p className="card admin-promo-empty">{templates.length ? "No campaigns in this group yet. Start with one of its reusable templates." : "No campaigns in this group yet."}</p>}
      </section>;
    })}
  </div>;
}
