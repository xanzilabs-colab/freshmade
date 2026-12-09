import type { Metadata } from "next";
import { DriverShell } from "@/components/driver/driver-shell";
import "./driver.css";

export const metadata: Metadata = { title: "Driver portal | FreshMade", robots: { index: false, follow: false }, manifest: "/driver/manifest.webmanifest" };
export default function DriverLayout({ children }: { children: React.ReactNode }) {
  return <DriverShell>{children}</DriverShell>;
}
