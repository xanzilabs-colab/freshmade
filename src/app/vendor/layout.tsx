import type { Metadata } from "next";
import { VendorNavigation } from "@/components/vendor/vendor-navigation";

export const metadata: Metadata = { title: "Vendor portal | Fetcha", robots: { index: false, follow: false }, manifest: "/vendor/manifest.webmanifest?v=2" };
export default function VendorLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="vendor-shell min-h-screen">
      <VendorNavigation />
      {children}
    </div>
  );
}
