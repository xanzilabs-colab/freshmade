import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import { demoVendorsEnabled, hasSupabaseEnv } from "@/lib/env";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { ProductList } from "@/components/customer/product-list";
import { catalogImageUrl } from "@/lib/catalog-images";

export const dynamic = "force-dynamic";

export default async function Storefront({ params }: { params: Promise<{ slug: string }> }) {
  if (!hasSupabaseEnv()) return <main className="mx-auto max-w-xl p-6"><Link href="/" className="text-[var(--primary-700)]">← Freshamade</Link><h1 className="mt-8 text-3xl font-black">Set up Freshamade first</h1><p className="mt-2 text-[var(--text-2)]">Add your Supabase project keys to load vendor storefronts.</p></main>;
  const { slug } = await params;
  const admin = supabaseAdmin();
  let vendorQuery = admin.from("vendors")
    .select("id,slug,business_name,description,public_area_label,logo_path,cover_path,is_demo,compliance_documents_due_at,categories(name,emoji),products(id,name,description,menu_category,price_cents,is_available,track_stock,stock_count,ready_now,deleted_at,product_images(path,sort_order))")
    .eq("slug", slug).eq("status", "active").single();
  if (!demoVendorsEnabled()) vendorQuery = admin.from("vendors")
    .select("id,slug,business_name,description,public_area_label,logo_path,cover_path,is_demo,compliance_documents_due_at,categories(name,emoji),products(id,name,description,menu_category,price_cents,is_available,track_stock,stock_count,ready_now,deleted_at,product_images(path,sort_order))")
    .eq("slug", slug).eq("status", "active").eq("is_demo", false).single();
  const { data: vendor, error } = await vendorQuery;
  if (error || !vendor || (vendor.compliance_documents_due_at && Date.parse(vendor.compliance_documents_due_at) <= Date.now())) notFound();
  const { data: isOpen, error: openError } = await supabaseAdmin().rpc("vendor_is_open_now", { p_vendor: vendor.id });
  if (openError) throw openError;
  const products = (vendor.products ?? []).filter((product) => !product.deleted_at).map((product) => ({
    ...product,
    image: catalogImageUrl(
      product.product_images?.slice().sort((a, b) => a.sort_order - b.sort_order)[0]?.path ?? null,
      (path) => admin.storage.from("product-images").getPublicUrl(path).data.publicUrl,
    ),
  }));
  const logo = catalogImageUrl(vendor.logo_path, (path) => admin.storage.from("vendor-assets").getPublicUrl(path).data.publicUrl);
  const cover = catalogImageUrl(vendor.cover_path, (path) => admin.storage.from("vendor-assets").getPublicUrl(path).data.publicUrl);
  return (
    <main className="mx-auto min-h-screen max-w-3xl px-4 pb-40">
      <header className="flex h-14 items-center justify-between border-b border-[var(--line)]"><Link className="font-bold text-[var(--primary-800)]" href="/">← Freshamade</Link><Link href="/cart" className="btn btn-secondary">Cart</Link></header>
      <section className="relative my-6 overflow-hidden rounded-3xl bg-gradient-to-br from-[var(--primary-900)] to-[var(--primary-600)] p-7 text-white">
        {cover && <Image src={cover} alt="" fill sizes="100vw" unoptimized className="object-cover opacity-35" />}
        <div className="relative">
        <p className="text-sm font-bold opacity-80">{vendor.categories?.[0]?.emoji} {vendor.categories?.[0]?.name}</p>
        <div className="mt-2 flex items-center gap-3">{logo && <Image src={logo} alt="" width={56} height={56} unoptimized className="h-14 w-14 rounded-full border-2 border-white/60 bg-white object-cover" />}<h1 className="text-3xl font-black">{vendor.business_name}</h1></div>
        <p className="mt-2 max-w-xl text-white/85">{vendor.description || "Locally made, ready to order."}</p>
        <p className="mt-4 text-sm">{vendor.public_area_label ?? "Lebowakgomo"} · {isOpen ? "Open now" : "Closed now"}</p>
        {vendor.is_demo && <p className="mt-2 text-xs font-bold uppercase tracking-wide text-white/80">Demo shop · sample menu and location</p>}
        </div>
      </section>
      <h2 className="mb-4 text-xl font-extrabold">Menu</h2>
      <ProductList vendor={{ id: vendor.id, slug: vendor.slug, business_name: vendor.business_name }} products={products} isOpen={Boolean(isOpen)} />
    </main>
  );
}
