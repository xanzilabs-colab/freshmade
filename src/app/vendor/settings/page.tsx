"use client";

import Link from "next/link";
import { LocationPermissionSettings } from "@/components/permissions/app-permissions";
import { PushSubscribe } from "@/components/customer/push-subscribe";
import { WhatsAppNotificationSettings } from "@/components/notifications/whatsapp-notification-settings";
import { VendorSignOut } from "@/components/vendor/vendor-signout";
import { useEffect, useState } from "react";

const settings = [
  ["Business profile", "/vendor/settings/profile"],
  ["Opening hours", "/vendor/settings/hours"],
  ["Delivery and collection", "/vendor/settings/fulfilment"],
  ["Location", "/vendor/settings/location"],
  ["Bank details", "/vendor/settings/bank"],
];

export default function VendorSettingsPage() {
  const [onlyPayShap, setOnlyPayShap] = useState(false);
  useEffect(() => {
    let active = true;
    void fetch("/api/payments/config", { cache: "no-store" })
      .then(async (response) => {
        const body = await response.json() as { onlyPayShap?: boolean };
        if (response.ok && active) setOnlyPayShap(body.onlyPayShap === true);
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);
  const visibleSettings = onlyPayShap ? settings.filter(([label]) => label !== "Bank details") : settings;
  return <main className="vendor-page vendor-settings-index mx-auto max-w-xl px-4 py-6 pb-32">
    <Link href="/vendor" className="font-bold text-[var(--primary-700)]">{"<"} Vendor home</Link>
    <p className="vendor-page-kicker">Shop details</p>
    <h1 className="my-2 text-3xl font-black">Settings</h1>
    <p className="vendor-page-intro">Set up the details customers see and how you want to receive and prepare orders.</p>
    <div className="vendor-settings-links space-y-3">{visibleSettings.map(([label, href]) => <Link className="vendor-settings-link card flex items-center justify-between p-4 font-semibold" key={href} href={href}>{label}<span aria-hidden>›</span></Link>)}</div>
    <h2 className="mt-8 text-xl font-black">App permissions</h2>
    <div className="mt-3 space-y-3">
      <LocationPermissionSettings app="vendor" />
      <PushSubscribe app="vendor" />
      <WhatsAppNotificationSettings role="vendor" />
    </div>
    <VendorSignOut />
  </main>;
}
