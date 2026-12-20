"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

export function AdminAdCampaignLink() {
  const [pending, setPending] = useState(0);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const response = await fetch("/api/admin/ad-campaigns", { cache: "no-store" });
        const body = await response.json() as {
          campaigns?: { status?: string }[];
          pendingVisibilityBookings?: { id: string }[];
        };
        if (!response.ok || !active) return;
        const campaignCount = body.campaigns?.filter((campaign) => ["pending_review", "pending_payment"].includes(campaign.status ?? "")).length ?? 0;
        setPending(campaignCount + (body.pendingVisibilityBookings?.length ?? 0));
      } catch {
        if (active) setPending(0);
      }
    }
    void load();
    const timer = window.setInterval(() => void load(), 60_000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);

  return <Link href="/admin/ad-campaigns">Ad Campaigns{pending > 0 && <span className="admin-nav-badge">{pending > 99 ? "99+" : pending}</span>}</Link>;
}
