import { ShopListEditor } from "@/components/customer/shop-list-editor";
import type { ShopListKind } from "@/lib/shop-lists";

const kinds = new Set<ShopListKind>(["shopping", "stokvel", "errands"]);

export default async function NewShopListPage({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  const { kind } = await searchParams;
  const selectedKind = kinds.has(kind as ShopListKind) ? kind as ShopListKind : "shopping";
  return <ShopListEditor kind={selectedKind} />;
}
