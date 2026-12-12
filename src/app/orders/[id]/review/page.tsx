import { ReviewOrderForm } from "@/components/customer/review-order-form";
import { OrderDetail } from "@/components/customer/order-detail";

export default async function OrderReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <><OrderDetail id={id} /><ReviewOrderForm orderId={id} /></>;
}
