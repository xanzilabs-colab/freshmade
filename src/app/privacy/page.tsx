import Link from "next/link";
import { CustomerHeader, CustomerPageBack } from "@/components/customer/customer-header";

export default function Privacy() {
  return <div className="customer-app cm-legal-page">
    <CustomerHeader />
    <main className="cm-page">
      <CustomerPageBack href="/account" label="Account" />
      <article className="cm-legal-content">
        <p className="cm-eyebrow">PRIVACY</p>
        <h1>Privacy and your data</h1>
        <p>We collect your name, WhatsApp number, delivery location and order details to connect customers with local vendors and fulfil orders. For vendor accounts, we also use the owner name, business details and verified WhatsApp number to provide the vendor dashboard and recognize messages sent to FreshMade on WhatsApp.</p>
        <p>Your precise delivery location is shared only with the vendor when needed and the driver assigned to your delivery. When you search for an address or choose your current location, its coordinates or search text may be sent to HERE when configured, with OpenStreetMap Nominatim and Photon used as fallbacks to find a readable address. Delivery fees and driver earnings use HERE road routes when configured; if HERE routing is unavailable, FreshMade estimates road distance using a buffered straight-line distance. These services may process location information under their own terms. We do not sell your personal information.</p>
        <h2>Your data requests</h2>
        <p>You can request access to or deletion of your account data from the account page. Order, vendor, and payment records may be retained where required for legal and accounting purposes.</p>
        <Link href="/account/privacy" className="cm-button">Account and data requests</Link>
      </article>
    </main>
  </div>;
}
