"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import appConfig from "../../config/fetcha-apps.json";
import { isIosDevice, isStandaloneWebApp } from "@/lib/device-platform";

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
  const [showIosInstructions, setShowIosInstructions] = useState(false);

  useEffect(() => {
    const userAgent = navigator.userAgent;
    if (isStandaloneWebApp() || appConfig.androidApps.some((app) => userAgent.includes(app.userAgent))) return;

    const app = appConfig.androidApps.find((entry) => entry.host === window.location.hostname.toLowerCase());
    if (!app) return;

    setDetails({ app, icon: APP_ICONS[app.role], isIos: isIosDevice() });
  }, []);

  if (!details || dismissed) return null;

  return (
    <>
      <aside
        aria-label={`${details.app.name} app installation`}
        className="fixed inset-x-3 z-[100] mx-auto flex max-w-lg items-center gap-3 rounded-2xl border border-teal-100 bg-white p-3 text-slate-900 shadow-2xl"
        style={{ bottom: "calc(env(safe-area-inset-bottom, 0px) + 0.75rem)" }}
      >
        <Image src={details.icon} alt="" width={48} height={48} className="shrink-0 rounded-xl" />
        <div className="min-w-0 flex-1">
          <p className="font-bold">{details.app.name} {details.isIos ? "web app" : "app"}</p>
          <p className="text-sm text-slate-600">
            {details.isIos ? "Add this web app to your Home Screen for quick, app-like access." : "Get the Android app for a faster mobile experience."}
          </p>
        </div>
        {details.isIos ? (
          <button
            type="button"
            className="shrink-0 rounded-xl bg-teal-700 px-3 py-2 text-sm font-bold text-white"
            onClick={() => setShowIosInstructions(true)}
          >
            Install web app
          </button>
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
          aria-label="Dismiss app installation prompt"
          className="self-start rounded-full px-2 py-1 text-lg leading-none text-slate-500 hover:bg-slate-100"
          onClick={() => setDismissed(true)}
        >
          ×
        </button>
      </aside>
      {showIosInstructions && (
        <div
          className="fixed inset-0 z-[110] flex items-end justify-center bg-slate-950/50 p-3 sm:items-center"
          onClick={(event) => {
            if (event.target === event.currentTarget) setShowIosInstructions(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="fetcha-ios-install-title"
            className="w-full max-w-md rounded-2xl bg-white p-5 text-slate-900 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="fetcha-ios-install-title" className="text-lg font-bold">Add Fetcha to your Home Screen</h2>
                <p className="mt-1 text-sm text-slate-600">This installs the Fetcha website as a web app. There is no iPhone App Store app yet.</p>
              </div>
              <button
                type="button"
                aria-label="Close installation instructions"
                className="rounded-full px-2 py-1 text-lg leading-none text-slate-500 hover:bg-slate-100"
                onClick={() => setShowIosInstructions(false)}
              >
                ×
              </button>
            </div>
            <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm">
              <li>Open this page in Safari.</li>
              <li>Tap Safari&apos;s Share button.</li>
              <li>Choose <strong>Add to Home Screen</strong>, then tap <strong>Add</strong>.</li>
            </ol>
          </section>
        </div>
      )}
    </>
  );
}
