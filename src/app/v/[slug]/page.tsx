import Link from "next/link";
import { notFound } from "next/navigation";
import { hasSupabaseEnv } from "@/lib/env";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { ProductList } from "@/components/customer/product-list";

export const dynamic = "force-dynamic";

export default async function Storefront({ params }: { params: Promise<{ slug: string }> }) {
  if (!hasSupabaseEnv()) return <main className="mx-auto max-w-xl p-6"><Link href="/" className="text-[var(--primary-700)]">← Freshamade</Link><h1 className="mt-8 text-3xl font-black">Set up Freshamade first</h1><p className="mt-2 text-[var(--text-2)]">Add your Supabase project keys to load vendor storefronts.</p></main>;
  const { slug } = await params;
  const { data: vendor, error } = await supabaseAdmin().from("vendors")
    .select("id,slug,business_name,description,public_area_label,categories(name,emoji),products(id,name,description,price_cents,is_available,track_stock,stock_count,ready_now,deleted_at,product_images(path,sort_order))")
    .eq("slug", slug).eq("status", "active").single();
  if (error || !vendor) notFound();
  const { data: isOpen, error: openError } = await supabaseAdmin().rpc("vendor_is_open_now", { p_vendor: vendor.id });
  if (openError) throw openError;
  const products = (vendor.products ?? []).filter((product) => !product.deleted_at).map((product) => ({
    ...product,
    image: product.product_images?.slice().sort((a, b) => a.sort_order - b.sort_order)[0]?.path
      ? supabaseAdmin().storage.from("product-images").getPublicUrl(product.product_images.slice().sort((a, b) => a.sort_order - b.sort_order)[0].path).data.publicUrl
      : null,
  }));
  return (
    <main className="mx-auto min-h-screen max-w-3xl px-4 pb-40">
      <header className="flex h-14 items-center justify-between border-b border-[var(--line)]"><Link className="font-bold text-[var(--primary-800)]" href="/">← Freshamade</Link><Link href="/cart" className="btn btn-secondary">Cart</Link></header>
      <section className="my-6 rounded-3xl bg-gradient-to-br from-[var(--primary-900)] to-[var(--primary-600)] p-7 text-white">
        <p className="text-sm font-bold opacity-80">{vendor.categories?.[0]?.emoji} {vendor.categories?.[0]?.name}</p>
        <h1 className="mt-2 text-3xl font-black">{vendor.business_name}</h1>
        <p className="mt-2 max-w-xl text-white/85">{vendor.description || "Locally made, ready to order."}</p>
        <p className="mt-4 text-sm">{vendor.public_area_label ?? "Lebowakgomo"} · {isOpen ? "Open now" : "Closed now"}</p>
      </section>
      <h2 className="mb-4 text-xl font-extrabold">Menu</h2>
      <ProductList vendor={{ id: vendor.id, slug: vendor.slug, business_name: vendor.business_name }} products={products} isOpen={Boolean(isOpen)} />
    </main>
  );
}
