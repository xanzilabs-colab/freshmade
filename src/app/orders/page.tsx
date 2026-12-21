import { OrdersList } from "@/components/customer/orders-list";

export default async function Orders({ searchParams }: { searchParams: Promise<{ paid?: string }> }) {
  const { paid } = await searchParams;
  return <OrdersList paymentComplete={Boolean(paid)} paidGroupId={paid} />;
}