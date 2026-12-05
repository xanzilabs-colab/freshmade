import type { Metadata, Viewport } from "next";
import { CartProvider } from "@/components/customer/cart-store";
import { CustomerChrome } from "@/components/customer/customer-chrome";
import "leaflet/dist/leaflet.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Freshamade | Local food, made nearby",
  description: "Order fresh food from local Lebowakgomo businesses.",
  manifest: "/manifest.webmanifest",
  applicationName: "Freshamade",
};

export const viewport: Viewport = { themeColor: "#14532D" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body><CartProvider>{children}<CustomerChrome /></CartProvider></body></html>;
}
