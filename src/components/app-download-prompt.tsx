"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import appConfig from "../../config/fetcha-apps.json";
import { isIosDevice } from "@/lib/device-platform";

type AppDownload = (typeof appConfig.androidApps)[number];

type PromptDetails = {
  app: AppDownload;
  icon: string;
  isIos: boolean;
};

const APP_ICONS: Record<AppDownload["role"], string> = {
  customer: "/fetcha-assets/app-icon.png",
  driver: "/icons/driver/play-store-512.png",
  vendor: "/icons/vendor/play-store-512.png",
};

export function AppDownloadPrompt() {
  const [details, setDetails] = useState<PromptDetails | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const userAgent = navigator.userAgent;
    if (appConfig.androidApps.some((app) => userAgent.includes(app.userAgent))) return;

    const app = appConfig.androidApps.find((entry) => entry.host === window.location.hostname.toLowerCase());
    if (!app) return;

    setDetails({ app, icon: APP_ICONS[app.role], isIos: isIosDevice() });
  }, []);

  if (!details || dismissed) return null;

  return (
    <aside
      aria-label={`${details.app.name} app download`}
      className="fixed inset-x-3 z-[100] mx-auto flex max-w-lg items-center gap-3 rounded-2xl border border-teal-100 bg-white p-3 text-slate-900 shadow-2xl"
      style={{ bottom: "calc(env(safe-area-inset-bottom, 0px) + 0.75rem)" }}
    >
      <Image src={details.icon} alt="" width={48} height={48} className="shrink-0 rounded-xl" />
      <div className="min-w-0 flex-1">
        <p className="font-bold">{details.app.name} app</p>
        <p className="text-sm text-slate-600">
          {details.isIos ? "The iPhone app is coming soon. Keep using the web app for now." : "Get the Android app for a faster mobile experience."}
        </p>
      </div>
      {details.isIos ? (
        <span className="shrink-0 rounded-full bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-600">iPhone · Coming soon</span>
      ) : (
        <a
          className="shrink-0 rounded-xl bg-teal-700 px-3 py-2 text-sm font-bold text-white"
          href={details.app.downloadPath}
          download
        >
          Download app
        </a>
      )}
      <button
        type="button"
        aria-label="Dismiss app download prompt"
        className="self-start rounded-full px-2 py-1 text-lg leading-none text-slate-500 hover:bg-slate-100"
        onClick={() => setDismissed(true)}
      >
        ×
      </button>
    </aside>
  );
}
