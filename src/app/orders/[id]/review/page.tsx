import { CustomerHeader, CustomerPageBack } from "@/components/customer/customer-header";
import { ReviewOrderForm } from "@/components/customer/review-order-form";

export default async function OrderReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <div className="customer-app cm-orders-page">
    <CustomerHeader />
    <main className="cm-page">
      <CustomerPageBack href={`/orders/${id}`} label="Order details" />
      <ReviewOrderForm orderId={id} />
    </main>
  </div>;
}
