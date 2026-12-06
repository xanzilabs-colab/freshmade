import type { Metadata } from "next";
import "./vendor-tailwind.css";
import { VendorNavigation } from "@/components/vendor/vendor-navigation";

export const metadata: Metadata = { title: "Vendor portal | Freshamade", robots: { index: false, follow: false }, manifest: "/vendor/manifest.webmanifest" };
export default function VendorLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="vendor-shell min-h-screen">
      <VendorNavigation />
      {children}
    </div>
  );
}
