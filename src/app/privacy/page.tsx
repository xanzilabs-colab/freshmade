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
        <p>Your precise delivery location is shared only with the vendor when needed and the driver assigned to your delivery. When you choose your current location, we send its coordinates to Photon (Komoot) to find a readable nearby address. To calculate delivery fees and check service coverage, we also send the delivery location and vendor pickup coordinates to the Open Source Routing Machine (OSRM) public routing service. These public services may process coordinates under their own terms. We do not sell your personal information.</p>
        <h2>Your data requests</h2>
        <p>You can request access to or deletion of your account data from the account page. Order, vendor, and payment records may be retained where required for legal and accounting purposes.</p>
        <Link href="/account/privacy" className="cm-button">Account and data requests</Link>
      </article>
    </main>
  </div>;
}
