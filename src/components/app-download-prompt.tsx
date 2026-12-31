"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import appConfig from "../../config/fetcha-apps.json";
import { isIosDevice, isStandaloneWebApp } from "@/lib/device-platform";
import { isAuthenticationRoute } from "@/lib/customer-chrome-routing";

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
  const pathname = usePathname();
  const [details, setDetails] = useState<PromptDetails | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [showIosInstructions, setShowIosInstructions] = useState(false);

  useEffect(() => {
    setDetails(null);
    const currentPath = pathname ?? window.location.pathname;
    if (isAuthenticationRoute(currentPath)) return;

    const userAgent = navigator.userAgent;
    if (isStandaloneWebApp() || appConfig.androidApps.some((app) => userAgent.includes(app.userAgent))) return;

    const app = appConfig.androidApps.find((entry) => entry.host === window.location.hostname.toLowerCase());
    if (!app) return;

    setDetails({ app, icon: APP_ICONS[app.role], isIos: isIosDevice() });
  }, [pathname]);

  if (!details || dismissed) return null;

  return (
    <>
      <aside
        aria-label={`${details.app.name} app installation`}
        className="fixed inset-x-3 z-[100] mx-auto max-w-lg rounded-3xl border border-teal-100 bg-white p-4 text-slate-900 shadow-[0_20px_60px_-18px_rgba(15,53,54,0.38)] sm:p-5"
        style={{ bottom: "calc(env(safe-area-inset-bottom, 0px) + 0.75rem)" }}
      >
        <div className="flex min-w-0 items-start gap-3 sm:gap-4">
          <Image src={details.icon} alt="" width={56} height={56} className="size-14 shrink-0 rounded-2xl shadow-sm" />
          <div className="min-w-0 flex-1 pt-0.5">
            <p className="text-base font-extrabold tracking-tight">{details.app.name}</p>
            <p className="mt-1 text-sm leading-5 text-slate-600">
              {details.isIos
                ? "Add Fetcha to your Home Screen for quick, app-like access."
                : `Download the ${details.app.name} Android app for quick access wherever you go.`}
            </p>
          </div>
          <button
            type="button"
            aria-label="Dismiss app installation prompt"
            className="-mr-1 -mt-1 grid size-9 shrink-0 place-items-center rounded-full text-xl leading-none text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
            onClick={() => setDismissed(true)}
          >
            ×
          </button>
        </div>
        {details.isIos ? (
          <button
            type="button"
            className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-teal-800 px-4 py-3 text-sm font-bold !text-white shadow-sm transition hover:bg-teal-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
            onClick={() => setShowIosInstructions(true)}
          >
            How to install on iPhone
          </button>
        ) : (
          <a
            className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-teal-800 px-4 py-3 text-sm font-bold !text-white shadow-sm transition hover:bg-teal-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
            href={details.app.downloadPath}
            download
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="size-5">
              <path d="M10 2.5v9m0 0 3.5-3.5M10 11.5 6.5 8M3.5 13.5v2a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Download for Android
          </a>
        )}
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
