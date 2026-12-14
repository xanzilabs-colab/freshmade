import type { Metadata } from "next";
import { PublicParcelTracking } from "@/components/customer/parcels";

export const metadata: Metadata = {
  title: "Parcel tracking | FreshMade",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function PublicParcelTrackingPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <PublicParcelTracking token={token} />;
}
