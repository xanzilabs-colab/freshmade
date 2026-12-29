import type { Metadata, Viewport } from "next";
import { CartProvider } from "@/components/customer/cart-store";
import { CustomerChrome } from "@/components/customer/customer-chrome";
import { TomTomProvider } from "@/components/maps/tomtom-provider";
import { RouteLoadingIndicator } from "@/components/ui/route-loading-indicator";
import { ServiceStatusBanner } from "@/components/customer/service-status-banner";
import { ServiceWorkerRegistration } from "@/components/service-worker-registration";
import { AppLinkHandler } from "@/components/native/app-link-handler";
import { AppDownloadPrompt } from "@/components/app-download-prompt";
import "maplibre-gl/dist/maplibre-gl.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Fetcha — Food, groceries, errands and parcels, delivered",
  description: "Fetcha brings you fast food, groceries, alcohol and more. Send a list and a rider will find it, buy it and deliver it. Send parcels too.",
  manifest: "/manifest.webmanifest?v=3",
  applicationName: "Fetcha",
  appleWebApp: { capable: true, title: "Fetcha", statusBarStyle: "default" },
  icons: {
    icon: [
      { url: "/fetcha-assets/favicon.png?v=3", type: "image/png", sizes: "512x512" },
      { url: "/icons/fetcha-32.png?v=3", type: "image/png", sizes: "32x32" },
      { url: "/icons/fetcha-16.png?v=3", type: "image/png", sizes: "16x16" },
    ],
    apple: [{ url: "/icons/fetcha-180.png?v=3", type: "image/png", sizes: "180x180" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  themeColor: "#006060",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" data-scroll-behavior="smooth"><body><AppLinkHandler /><ServiceWorkerRegistration /><TomTomProvider><CartProvider><ServiceStatusBanner />{children}<RouteLoadingIndicator /><CustomerChrome /><AppDownloadPrompt /></CartProvider></TomTomProvider></body></html>;
}
