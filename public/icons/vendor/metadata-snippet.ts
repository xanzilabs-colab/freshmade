// Next.js app/layout.tsx  (copy /icons into public/, favicon.ico into app/ or public/)
export const metadata = {
  title: "Fetcha Vendor",
  manifest: "/manifest.json",
  themeColor: "#006060",
  icons: {
    icon: [
      { url: "/favicon.ico" },
      { url: "/icons/fetcha-vendor-32.png", sizes: "32x32", type: "image/png" },
      { url: "/icons/fetcha-vendor-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180" }],
  },
};
