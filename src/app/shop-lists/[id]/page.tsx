import { notFound } from "next/navigation";
import { ShopListDetail } from "@/components/customer/shop-list-detail";

export default async function ShopListDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ warning?: string; payment?: string }>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) notFound();
  const paymentMessage = query.payment === "paid"
    ? "Payment received. Your shopper can now start shopping."
    : query.payment === "failed" ? "Payment did not complete. You can try again."
      : query.payment === "cancelled" ? "Payment was cancelled. Your list is still saved." : "";
  return <ShopListDetail listId={id} initialWarning={query.warning ?? ""} paymentMessage={paymentMessage} />;
}
