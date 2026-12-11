import type { Metadata, Viewport } from "next";
import { CartProvider } from "@/components/customer/cart-store";
import { CustomerChrome } from "@/components/customer/customer-chrome";
import { RouteLoadingIndicator } from "@/components/ui/route-loading-indicator";
import "leaflet/dist/leaflet.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Freshamade – Order from local cooks, bakers and growers",
  description: "Discover local cooks, bakers, and growers around Lebowakgomo. Order for delivery or collection.",
  manifest: "/manifest.webmanifest",
  applicationName: "FreshMade",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#fbfaf5",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" data-scroll-behavior="smooth"><body><CartProvider>{children}<RouteLoadingIndicator /><CustomerChrome /></CartProvider></body></html>;
}
