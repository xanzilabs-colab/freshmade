"use client";

import Link from "next/link";
import Image from "next/image";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import { AppPermissionPrompt } from "@/components/permissions/app-permissions";
import { RoleNotificationBell } from "@/components/notifications/role-notification-bell";
import { DriverOnboarding } from "@/components/driver/driver-onboarding";
import { Loader } from "@/components/ui/loader";

type DriverProfile = {
  display_name: string;
  vehicle_type: string;
  is_on_duty: boolean;
  is_demo: boolean;
  is_livestock_courier: boolean;
  manually_onboarded: boolean;
  onboarding_complete: boolean;
};
type WalletEntry = { order_id: string | null; parcel_id: string | null; shop_run_id: string | null; entry_type: string; order_number: string | null; amount_cents: number; status: string; memo: string; created_at: string };
type DriverWallet = { available_cents: number; pending_cents: number; entries: WalletEntry[] };
type DriverPortalContextValue = {
  profile: DriverProfile | null;
  wallet: DriverWallet | null;
  loading: boolean;
  activeCount: number;
  setActiveCount: (count: number) => void;
};

const DriverPortalContext = createContext<DriverPortalContextValue | null>(null);
const navItems = [
  { label: "Board", href: "/driver", icon: <><path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/></> },
  { label: "Active", href: "/driver/active", icon: <><circle cx="5.5" cy="17" r="3"/><circle cx="18.5" cy="17" r="3"/><path d="M5.5 17l4-8h5l4 8M9.5 9L8 6H5M13 9l-1.5 8"/></> },
  { label: "Map", href: "/driver/map", icon: <><path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/></> },
  { label: "Earnings", href: "/driver/earnings", icon: <><rect x="3" y="6" width="18" height="13" rx="2.5"/><path d="M3 10h18M16 14.5h2"/></> },
  { label: "History", href: "/driver/history", icon: <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></> },
  { label: "Account", href: "/driver/account", icon: <><circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/></> },
];

export function useDriverPortal() {
  const value = useContext(DriverPortalContext);
  if (!value) throw new Error("Driver portal context is missing.");
  return value;
}

export function DriverShell({ children, initialOnboardingRequired = false }: { children: React.ReactNode; initialOnboardingRequired?: boolean }) {
  const pathname = usePathname();
  const isLogin = pathname === "/driver/login";
  const isApplication = pathname === "/driver/apply";
  const isAuthPage = isLogin || isApplication;
  const [profile, setProfile] = useState<DriverProfile | null>(null);
  const [wallet, setWallet] = useState<DriverWallet | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [activeCount, setActiveCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [apiOnboardingRequired, setApiOnboardingRequired] = useState(false);

  useEffect(() => {
    if (isAuthPage) {
      setProfileLoading(false);
      return;
    }
    let current = true;
    setProfileLoading(true);
    fetch("/api/driver/profile", { cache: "no-store" }).then(async (response) => {
      const body = await response.json() as { profile?: DriverProfile; wallet?: DriverWallet };
      if (!response.ok) throw new Error("Could not load driver settings.");
      if (current && body.profile) {
        setProfile(body.profile);
        setWallet(body.wallet ?? null);
        setApiOnboardingRequired(Boolean(!body.profile.is_demo && !body.profile.onboarding_complete));
      }
    }).catch(() => {
      if (current) {
        setProfile(null);
        setNotice("Could not load driver settings. Refresh the page to try again.");
      }
    }).finally(() => {
      if (current) {
        setProfileLoading(false);
      }
    });
    return () => { current = false; };
  }, [isAuthPage]);

  const updateDuty = useCallback(async () => {
    if (!profile || busy) return;
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch("/api/driver/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_on_duty: !profile.is_on_duty }),
      });
      const body = await response.json() as { error?: string; profile?: { is_on_duty: boolean } };
      if (!response.ok || !body.profile) throw new Error(body.error ?? "Could not update duty status.");
      setProfile({ ...profile, is_on_duty: body.profile.is_on_duty });
      setNotice("");
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "Could not update duty status.");
    } finally {
      setBusy(false);
    }
  }, [profile, busy]);

  const contextValue = useMemo(() => ({ profile, wallet, loading: profileLoading, activeCount, setActiveCount }), [profile, wallet, profileLoading, activeCount]);
  const onboardingRequired = initialOnboardingRequired || apiOnboardingRequired;
  const portalContent = onboardingRequired
    ? <DriverOnboarding />
    : profileLoading && !isAuthPage
      ? <main className="driver-main"><Loader size={36} label="Loading your driver portal…" /></main>
      : children;

  return <DriverPortalContext.Provider value={contextValue}>
    <div className={`driver-shell ${isLogin ? "driver-login-shell" : ""} ${isApplication ? "driver-application-shell" : ""}`}>
      {!isAuthPage && !onboardingRequired && <header className="driver-top">
        <div className="driver-wrap driver-top-inner">
          <Link className="driver-logo" href="/driver" aria-label="Fetcha Driver home">
            <Image src="/fetcha-assets/logo-primary.png" alt="Fetcha" width={2314} height={584} priority />
            <em>Driver</em>
          </Link>
          <span className="driver-spacer" />
          <button
            className={`driver-duty ${profile?.is_on_duty ? "on" : ""}`}
            type="button"
            role="switch"
            aria-checked={Boolean(profile?.is_on_duty)}
            aria-busy={busy}
            aria-label={profile?.is_on_duty ? "Go off duty" : "Go on duty"}
            disabled={!profile || busy}
            onClick={() => void updateDuty()}
          >
            <span className="driver-duty-label">{busy ? "Updating…" : profile?.is_on_duty ? "On duty" : "Off duty"}</span>
            <span className="driver-switch" aria-hidden="true" />
          </button>
          <RoleNotificationBell role="driver" />
        </div>
      </header>}
      {!isAuthPage && !onboardingRequired && <AppPermissionPrompt app="driver" />}
      {portalContent}
      {!isAuthPage && !onboardingRequired && <nav className="driver-tabbar" aria-label="Primary">
        {navItems.map((item) => {
          const active = pathname === item.href || (item.href !== "/driver" && pathname?.startsWith(`${item.href}/`));
          return <Link key={item.href} className={`driver-tab ${active ? "active" : ""}`} href={item.href} aria-current={active ? "page" : undefined}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{item.icon}</svg>
            {item.label}
            {item.href === "/driver/active" && activeCount > 0 && <span className="driver-tab-dot">{activeCount}</span>}
          </Link>;
        })}
      </nav>}
      {notice && <div className="driver-toast" role="status">{notice}</div>}
    </div>
  </DriverPortalContext.Provider>;
}
