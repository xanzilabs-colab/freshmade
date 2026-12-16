"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { adCampaignHref, trackAdCampaignClick } from "@/lib/ad-campaign-destination";
import { normalizeAdCampaignAccentColor, type AdPlacement } from "@/lib/ad-templates";

type Campaign = {
  id: string;
  placement: AdPlacement;
  template_type: "full_hero" | "two_liner" | "single_hook" | "store_card";
  headline: string | null;
  subtext: string | null;
  cta_label: string;
  image_url: string | null;
  accent_color: string;
  target_type: "store" | "menu_item";
  target_item_id: string | null;
  vendors?: { slug?: string; business_name?: string; logo_path?: string } | { slug?: string; business_name?: string; logo_path?: string }[];
};

function CampaignSplitImage({ src }: { src: string | null }) {
  const [loaded, setLoaded] = useState(false);
  return <div className="cm-ad-split-image">
    <Image src="/assets/categories/Plates.webp" alt="" fill sizes="(max-width: 640px) 42vw, 260px" unoptimized />
    {src && <Image
      className={`cm-ad-split-image-remote${loaded ? " is-loaded" : ""}`}
      src={src}
      alt=""
      fill
      sizes="(max-width: 640px) 42vw, 260px"
      unoptimized
      onLoad={() => setLoaded(true)}
    />}
  </div>;
}

export function AdCampaignSlots({ placement }: { placement: AdPlacement }) {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const tracked = useRef(new Set<string>());

  useEffect(() => {
    let active = true;
    void fetch(`/api/ad-campaigns?placement=${placement}`, { cache: "no-store" })
      .then(async (response) => {
        const body = await response.json() as { campaigns?: Campaign[]; error?: string };
        if (!response.ok) throw new Error(body.error ?? "Could not load sponsored campaigns.");
        if (active) setCampaigns(body.campaigns ?? []);
      })
      .catch(() => { if (active) setCampaigns([]); });
    return () => { active = false; };
  }, [placement]);

  useEffect(() => {
    for (const campaign of campaigns) {
      if (tracked.current.has(campaign.id)) continue;
      tracked.current.add(campaign.id);
      void fetch(`/api/ad-campaigns/${campaign.id}/track`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "impression" }),
      });
    }
  }, [campaigns]);

  if (!campaigns.length) return null;
  return <section className={`cm-ad-slots cm-ad-slots--${placement}`} aria-label="Sponsored campaigns">
    {campaigns.map((campaign) => {
      const vendor = Array.isArray(campaign.vendors) ? campaign.vendors[0] : campaign.vendors;
      const href = adCampaignHref(campaign);
      const accentColor = normalizeAdCampaignAccentColor(campaign.accent_color);
      const onClick = () => trackAdCampaignClick(campaign.id);
      if (campaign.template_type === "store_card") return <Link key={campaign.id} className="cm-ad-sponsored-card" href={href} onClick={onClick}>
        <span className="cm-ad-sponsored-label">Sponsored</span><strong>{vendor?.business_name ?? "Local shop"}</strong><small>View menu · Fast local delivery</small>
      </Link>;
      if (campaign.template_type === "single_hook") return <Link key={campaign.id} className="cm-ad-strip" style={{ background: accentColor }} href={href} onClick={onClick}>
        {campaign.image_url && <Image src={campaign.image_url} alt="" width={44} height={44} unoptimized />}
        <strong>{campaign.headline}</strong><span>{campaign.cta_label} →</span>
      </Link>;
      if (campaign.template_type === "two_liner") return <Link key={campaign.id} className="cm-ad-split" style={{ backgroundColor: accentColor, "--ad-accent": accentColor } as React.CSSProperties} href={href} onClick={onClick}>
        <span><strong>{campaign.headline}</strong><small>{campaign.subtext}</small><b>{campaign.cta_label}</b></span>
        <CampaignSplitImage src={campaign.image_url} />
      </Link>;
      return <Link key={campaign.id} className="cm-ad-hero" style={{ background: accentColor }} href={href} onClick={onClick}>
        {campaign.image_url && <Image src={campaign.image_url} alt="" fill sizes="(max-width: 640px) 100vw, 700px" unoptimized />}
        <span><strong>{campaign.headline}</strong><small>{campaign.subtext}</small><b>{campaign.cta_label}</b></span>
      </Link>;
    })}
  </section>;
}
