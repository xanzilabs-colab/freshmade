import type { OptionSnapshot } from "@/lib/product-options";

export type CustomerOrder = {
  id: string;
  number: number;
  service_number?: string | null;
  status: string;
  fulfilment: string;
  total_cents: number;
  created_at: string;
  completed_at: string | null;
  ready_eta: string | null;
  prep_minutes?: number | null;
  is_immediate?: boolean;
  scheduled_delivery_at?: string | null;
  vendor_id: string;
  is_demo: boolean;
  has_review: boolean;
  vendor_logo_url?: string | null;
  vendors?: { business_name: string; slug: string; department?: string | null; default_prep_minutes?: number | null; logo_path?: string | null } | null;
  order_items: { product_id: string; name_snapshot: string; quantity: number; unit_price_cents: number; options_snapshot: OptionSnapshot[]; image_url?: string | null; fulfillment_status?: "pending" | "found" | "not_found"; found_qty?: number | null; checked_at?: string | null }[];
  review_rating: number | null;
};

export type CustomerOrderSnapshot = {
  orders: CustomerOrder[];
  accountRequired: boolean;
};

const snapshots = new Map<string, CustomerOrderSnapshot>();

export function getCustomerOrderSnapshot(customerId: string) {
  return snapshots.get(customerId) ?? null;
}

export function setCustomerOrderSnapshot(customerId: string, snapshot: CustomerOrderSnapshot) {
  snapshots.set(customerId, snapshot);
}

export function clearCustomerOrderSnapshots() {
  snapshots.clear();
}
