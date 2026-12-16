"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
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

function campaignHref(campaign: Campaign) {
  const vendor = Array.isArray(campaign.vendors) ? campaign.vendors[0] : campaign.vendors;
  if (campaign.target_type === "menu_item" && campaign.target_item_id && vendor?.slug) {
    return `/v/${vendor.slug}/i/${campaign.target_item_id}`;
  }
  return vendor?.slug ? `/v/${vendor.slug}` : "#market-results";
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

  async function click(campaign: Campaign) {
    await fetch(`/api/ad-campaigns/${campaign.id}/track`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "click" }),
    }).catch(() => undefined);
  }

  if (!campaigns.length) return null;
  return <section className={`cm-ad-slots cm-ad-slots--${placement}`} aria-label="Sponsored campaigns">
    {campaigns.map((campaign) => {
      const vendor = Array.isArray(campaign.vendors) ? campaign.vendors[0] : campaign.vendors;
      const href = campaignHref(campaign);
      const accentColor = normalizeAdCampaignAccentColor(campaign.accent_color);
      if (campaign.template_type === "store_card") return <Link key={campaign.id} className="cm-ad-sponsored-card" href={href} onClick={() => void click(campaign)}>
        <span className="cm-ad-sponsored-label">Sponsored</span><strong>{vendor?.business_name ?? "Local shop"}</strong><small>View menu · Fast local delivery</small>
      </Link>;
      if (campaign.template_type === "single_hook") return <Link key={campaign.id} className="cm-ad-strip" style={{ background: accentColor }} href={href} onClick={() => void click(campaign)}>
        {campaign.image_url && <Image src={campaign.image_url} alt="" width={44} height={44} unoptimized />}
        <strong>{campaign.headline}</strong><span>{campaign.cta_label} →</span>
      </Link>;
      if (campaign.template_type === "two_liner") return <Link key={campaign.id} className="cm-ad-split" style={{ backgroundColor: accentColor, "--ad-accent": accentColor } as React.CSSProperties} href={href} onClick={() => void click(campaign)}>
        <span><strong>{campaign.headline}</strong><small>{campaign.subtext}</small><b>{campaign.cta_label}</b></span>
        {campaign.image_url && <Image src={campaign.image_url} alt="" width={100} height={100} unoptimized />}
      </Link>;
      return <Link key={campaign.id} className="cm-ad-hero" style={{ background: accentColor }} href={href} onClick={() => void click(campaign)}>
        {campaign.image_url && <Image src={campaign.image_url} alt="" fill sizes="(max-width: 640px) 100vw, 700px" unoptimized />}
        <span><strong>{campaign.headline}</strong><small>{campaign.subtext}</small><b>{campaign.cta_label}</b></span>
      </Link>;
    })}
  </section>;
}
