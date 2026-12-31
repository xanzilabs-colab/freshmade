import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { AdminPayoutLink } from "@/components/admin/admin-payout-link";
import { AdminAdCampaignLink } from "@/components/admin/admin-ad-campaign-link";
import { onlyPayShapEnabled } from "@/lib/env";
import "./admin.css";

export const metadata: Metadata = { title: "Admin | Fetcha", robots: { index: false, follow: false } };
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const onlyPayShap = onlyPayShapEnabled();
  return <div className="admin-shell">
    <header className="admin-header">
      <div className="admin-header-inner">
        <Link className="admin-wordmark" href="/admin">
          <Image src="/fetcha-assets/logo-primary.png" alt="Fetcha" width={2314} height={584} priority />
          <small>OPERATIONS CONSOLE</small>
        </Link>
        <nav className="admin-nav" aria-label="Admin navigation">
          <Link href="/admin">Overview</Link>
          <Link href="/admin/vendors">Vendors</Link>
          <Link href="/admin/drivers">Drivers</Link>
          <Link href="/admin/customers">Customers</Link>
          <Link href="/admin/payments">Payments</Link>
          <Link href="/admin/vendor-categories">Vendor categories</Link>
          {!onlyPayShap && <AdminPayoutLink />}
          <Link href="/admin/finance">Finance</Link>
          <Link href="/admin/sales">Sales</Link>
          <Link href="/admin/revenue">Revenue</Link>
          <AdminAdCampaignLink />
          <Link href="/admin/campaign-settings">Campaign settings</Link>
          <Link href="/admin/orders">Orders</Link>
          <Link href="/admin/managed-orders">Managed orders</Link>
          <Link href="/admin/refunds">Refunds</Link>
          <Link href="/admin/promotions">Promotions</Link>
          <Link href="/admin/shop-catalogue">Shop Catalogue</Link>
          <Link href="/admin/shop-lists">Shop Lists</Link>
          <Link href="/admin/fresh-market">Fresh market moderation</Link>
          <Link href="/admin/boost-pricing">Boost pricing</Link>
          <Link href="/admin/discount-codes">Discount codes</Link>
          <Link href="/admin/support">Support</Link>
          <Link href="/admin/account">Account</Link>
        </nav>
      </div>
    </header>
    {children}
  </div>;
}
