import type { Metadata } from "next";
import { DriverShell } from "@/components/driver/driver-shell";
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
export default function DriverLayout({ children }: { children: React.ReactNode }) {
  return <DriverShell>{children}</DriverShell>;
}
