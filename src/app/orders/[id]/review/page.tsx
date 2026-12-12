import { ReviewOrderForm } from "@/components/customer/review-order-form";

export default async function OrderReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ReviewOrderForm orderId={id} />;
}
