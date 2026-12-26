import type { Metadata } from "next";
import { VendorNavigation } from "@/components/vendor/vendor-navigation";

export const metadata: Metadata = {
  title: "Vendor portal | Fetcha",
  robots: { index: false, follow: false },
  manifest: "/vendor/manifest.webmanifest?v=2",
  appleWebApp: { capable: true, title: "Fetcha Vendor", statusBarStyle: "default" },
  icons: {
    icon: [
      { url: "/icons/vendor/favicon.ico", type: "image/x-icon" },
      { url: "/icons/vendor/play-store-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/vendor/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};
export default function VendorLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="vendor-shell min-h-screen">
      <VendorNavigation />
      {children}
    </div>
  );
}
