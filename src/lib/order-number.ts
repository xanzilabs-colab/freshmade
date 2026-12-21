export type OrderNumberFields = {
  number?: number | string | null;
  service_number?: string | null;
};

export function formatOrderNumber(order: OrderNumberFields) {
  return order.service_number ?? String(order.number ?? "");
}
