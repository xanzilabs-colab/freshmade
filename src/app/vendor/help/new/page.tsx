import { SupportRequestForm } from "@/components/support/support-portal";

export default async function VendorHelpNewPage({ searchParams }: { searchParams: Promise<{ orderId?: string }> }) {
  const { orderId } = await searchParams;
  return <SupportRequestForm basePath="/vendor/help" orderId={orderId} />;
}
