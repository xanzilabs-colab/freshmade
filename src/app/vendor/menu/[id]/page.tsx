import { MenuItemEditor } from "@/components/vendor/menu-item-editor";

export default async function MenuItemPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <MenuItemEditor itemId={id} />;
}
