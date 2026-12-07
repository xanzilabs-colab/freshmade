import { SupportRequestForm } from "@/components/support/support-portal";

export default async function CustomerHelpNewPage({ searchParams }: { searchParams: Promise<{ orderId?: string }> }) {
  const { orderId } = await searchParams;
  return <div className="customer-app"><SupportRequestForm basePath="/account/help" orderId={orderId} /></div>;
}
