import type { Metadata } from "next";
import { ParcelTracking } from "@/components/customer/parcels";

export const metadata: Metadata = { title: "Parcel tracking | FreshMade" };

export default async function ParcelPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ParcelTracking id={id} />;
}
