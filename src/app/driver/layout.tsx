import type { Metadata } from "next";
import { DriverShell } from "@/components/driver/driver-shell";
import { DriverOnboarding } from "@/components/driver/driver-onboarding";
import { getDriverOnboardingStatus } from "@/lib/driver-onboarding";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServer } from "@/lib/supabase/server";
import "./driver.css";

export const metadata: Metadata = {
  title: "Driver portal | Fetcha",
  robots: { index: false, follow: false },
  manifest: "/driver/manifest.webmanifest?v=2",
  appleWebApp: { capable: true, title: "Fetcha Driver", statusBarStyle: "default" },
  icons: {
    icon: [
      { url: "/icons/driver/favicon.ico", type: "image/x-icon" },
      { url: "/icons/driver/play-store-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/driver/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};
export default async function DriverLayout({ children }: { children: React.ReactNode }) {
  let portalContent = children;
  let onboardingRequired = false;
  const supabase = await supabaseServer();
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  if (sessionData.session) {
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError) throw userError;
    if (!user) throw new Error("The driver session could not be verified.");
    const { data: profile, error } = await supabaseAdmin().from("profiles")
      .select("role").eq("id", user.id).maybeSingle();
    if (error) throw error;
    if (profile?.role === "driver") {
      const onboarding = await getDriverOnboardingStatus(user.id);
      if (onboarding && !onboarding.complete) {
        onboardingRequired = true;
        portalContent = <DriverOnboarding />;
      }
    }
  }
  return <DriverShell initialOnboardingRequired={onboardingRequired}>{portalContent}</DriverShell>;
}
