"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useDriverPortal } from "@/components/driver/driver-shell";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { deleteFirebaseWebPushTokenOnSignOut } from "@/lib/firebase-web-push-client";
import { GoogleIdentitySettings } from "@/components/auth/google-identity-settings";
import { clearClientReadCache } from "@/lib/client-read-cache";
import { LocationPermissionSettings } from "@/components/permissions/app-permissions";
import { PushSubscribe } from "@/components/customer/push-subscribe";
import { Loader } from "@/components/ui/loader";
import { zar } from "@/lib/money";
import { DriverAccountSettings } from "@/components/driver/driver-account-settings";
import { WhatsAppNotificationSettings } from "@/components/notifications/whatsapp-notification-settings";

const vehicleLabels: Record<string, string> = { bike: "Bicycle", car: "Car", motorcycle: "Motorbike / Motorcycle" };

export default function DriverAccountPage() {
  const { profile, wallet, loading } = useDriverPortal();
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);
  const [message, setMessage] = useState("");

  async function signOut() {
    setSigningOut(true);
    setMessage("");
    try {
      await deleteFirebaseWebPushTokenOnSignOut();
      const { error } = await supabaseBrowser().auth.signOut();
      if (error) throw error;
      clearClientReadCache();
      router.replace("/driver/login");
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not sign out.");
      setSigningOut(false);
    }
  }

  const displayName = profile?.display_name?.trim() || "Driver";
  const initials = displayName.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  const vehicle = profile ? vehicleLabels[profile.vehicle_type] ?? profile.vehicle_type : "";

  return <main className="driver-main">
    <div className="driver-page driver-account-page">
      <h1 className="driver-h1">Account</h1>
      <p className="driver-sub">Your driver profile and account links.</p>

      <section className="driver-account-profile" aria-labelledby="driver-account-profile-heading">
        <span className="driver-account-avatar" aria-hidden="true">{initials || "D"}</span>
        <div className="driver-account-identity">
          <h2 id="driver-account-profile-heading">{loading ? <Loader size={28} label="Loading driver profile…" /> : profile ? displayName : "Driver profile unavailable"}</h2>
          <p>{vehicle || "Driver profile"}</p>
        </div>
        {profile && <span className={`driver-account-duty ${profile.is_on_duty ? "is-on-duty" : ""}`}>
          <span aria-hidden="true" />{profile.is_on_duty ? "On duty" : "Off duty"}
        </span>}
      </section>

      <Link className="driver-account-wallet" href="/driver/earnings">
        <div>
          <small>Available delivery earnings</small>
          <strong>{loading ? <Loader size={24} label="Loading earnings…" /> : wallet ? zar(wallet.available_cents) : "Unavailable"}</strong>
        </div>
        <div>
          <small>Pending</small>
          <strong>{wallet ? zar(wallet.pending_cents) : "—"}</strong>
        </div>
        <span>View wallet and delivery history <b aria-hidden="true">›</b></span>
      </Link>

      {profile?.is_demo && <p className="driver-notice">Demo driver account. Delivery activity and estimates are fictional and are not real earnings.</p>}

      <section className="driver-section driver-account-section" aria-labelledby="driver-account-menu-heading">
        <div className="driver-section-heading"><h2 id="driver-account-menu-heading">Driver account</h2></div>
        <nav className="driver-card driver-account-menu" aria-label="Driver account">
          <Link className="driver-account-link" href="/driver/help">
            <AccountMenuIcon name="help" /><span><b>Help and support</b><small>Get help with the driver app</small></span><AccountChevron />
          </Link>
          <Link className="driver-account-link" href="/driver/earnings">
            <AccountMenuIcon name="earnings" /><span><b>Earnings</b><small>View your delivery wallet and activity</small></span><AccountChevron />
          </Link>
          <Link className="driver-account-link" href="/driver/history">
            <AccountMenuIcon name="history" /><span><b>Delivery history</b><small>See your completed deliveries</small></span><AccountChevron />
          </Link>
        </nav>
      </section>

      <GoogleIdentitySettings app="driver" />
      <DriverAccountSettings />
      <section className="driver-section driver-account-section" aria-labelledby="driver-account-permissions-heading">
        <div className="driver-section-heading"><h2 id="driver-account-permissions-heading">App permissions</h2></div>
        <LocationPermissionSettings app="driver" />
        <PushSubscribe app="driver" />
        <WhatsAppNotificationSettings role="driver" />
      </section>
      {message && <p className="fm-snackbar fm-snackbar--error" role="alert">{message}</p>}
      <button className="driver-account-signout" type="button" aria-busy={signingOut} disabled={signingOut} onClick={() => void signOut()}>
        <AccountMenuIcon name="signout" />{signingOut ? "Signing out…" : "Sign out"}
      </button>
    </div>
  </main>;
}

function AccountMenuIcon({ name }: { name: "help" | "earnings" | "history" | "signout" }) {
  const paths = {
    help: <><circle cx="12" cy="12" r="9" /><path d="M9.5 9.3a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7M12 17h.01" /></>,
    earnings: <><rect x="3" y="6" width="18" height="13" rx="2.5" /><path d="M3 10h18M16 14.5h2" /></>,
    history: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
    signout: <><path d="M10 17l5-5-5-5M15 12H3" /><path d="M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6" /></>,
  };
  return <svg className="driver-account-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

function AccountChevron() {
  return <svg className="driver-account-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg>;
}
