import { SupportRequestForm } from "@/components/support/support-portal";

export default async function DriverHelpNewPage({ searchParams }: { searchParams: Promise<{ orderId?: string }> }) {
  const { orderId } = await searchParams;
  return <SupportRequestForm basePath="/driver/help" orderId={orderId} />;
}
