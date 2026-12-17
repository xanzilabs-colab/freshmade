import type { Metadata, Viewport } from "next";
import { CartProvider } from "@/components/customer/cart-store";
import { CustomerChrome } from "@/components/customer/customer-chrome";
import { TomTomProvider } from "@/components/maps/tomtom-provider";
import { RouteLoadingIndicator } from "@/components/ui/route-loading-indicator";
import "maplibre-gl/dist/maplibre-gl.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Fetcha – Order from local cooks, bakers and growers",
  description: "Discover local cooks, bakers, and growers around Lebowakgomo. Order for delivery or collection.",
  manifest: "/manifest.webmanifest?v=2",
  applicationName: "Fetcha",
  icons: {
    icon: [
      { url: "/fetcha-assets/favicon.png?v=2", type: "image/png", sizes: "512x512" },
      { url: "/icons/fetcha-32.png?v=2", type: "image/png", sizes: "32x32" },
      { url: "/icons/fetcha-16.png?v=2", type: "image/png", sizes: "16x16" },
    ],
    apple: [{ url: "/icons/fetcha-180.png?v=2", type: "image/png", sizes: "180x180" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#04BDB7",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" data-scroll-behavior="smooth"><body><TomTomProvider><CartProvider>{children}<RouteLoadingIndicator /><CustomerChrome /></CartProvider></TomTomProvider></body></html>;
}
