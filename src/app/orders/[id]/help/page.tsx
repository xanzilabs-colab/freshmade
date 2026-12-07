import { SupportRequestForm } from "@/components/support/support-portal";

export default async function CustomerOrderHelpPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <div className="customer-app"><SupportRequestForm basePath="/account/help" orderId={id} /></div>;
}
