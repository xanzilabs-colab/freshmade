import type { Metadata } from "next";
import { ParcelHistory } from "@/components/customer/parcels";

export const metadata: Metadata = { title: "My parcels | FreshMade" };

export default function ParcelHistoryPage() {
  return <ParcelHistory />;
}
