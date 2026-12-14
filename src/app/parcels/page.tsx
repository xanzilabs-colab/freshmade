import type { Metadata } from "next";
import { ParcelRequest } from "@/components/customer/parcels";

export const metadata: Metadata = {
  title: "Send a parcel | FreshMade",
  description: "Book a local pickup and parcel delivery around Lebowakgomo.",
};

export default function ParcelsPage() {
  return <ParcelRequest />;
}
