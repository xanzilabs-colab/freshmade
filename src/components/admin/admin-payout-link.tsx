"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

export function AdminPayoutLink() {
  const [pending, setPending] = useState(0);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const config = await fetch("/api/payments/config", { cache: "no-store" });
        const configBody = await config.json() as { onlyPayShap?: boolean };
        if (config.ok && active) setHidden(configBody.onlyPayShap === true);
        if (configBody.onlyPayShap === true) return;
        const response = await fetch("/api/admin/payouts", { cache: "no-store" });
        const body = await response.json() as { payouts?: { status?: string }[] };
        if (!response.ok || !active) return;
        setPending(body.payouts?.filter((payout) => payout.status === "pending").length ?? 0);
      } catch {
        // The payout page reports request failures; navigation stays usable without its badge.
      }
    }
    void load();
    const timer = window.setInterval(() => void load(), 60_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  if (hidden) return null;
  return <Link href="/admin/payouts">Payouts{pending > 0 && <span className="admin-nav-badge">{pending > 99 ? "99+" : pending}</span>}</Link>;
}
