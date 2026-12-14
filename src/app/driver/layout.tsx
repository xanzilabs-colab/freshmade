import type { Metadata } from "next";
import { DriverShell } from "@/components/driver/driver-shell";
import "./driver.css";

export const metadata: Metadata = { title: "Driver portal | Fetcha", robots: { index: false, follow: false }, manifest: "/driver/manifest.webmanifest?v=2" };
export default function DriverLayout({ children }: { children: React.ReactNode }) {
  return <DriverShell>{children}</DriverShell>;
}
