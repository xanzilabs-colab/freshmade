import { OrderTracking } from "@/components/customer/order-tracking";

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <OrderTracking orderId={id} />;
}
