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
        <p>We collect your name, WhatsApp number, delivery location and order details to connect customers with local vendors and fulfil orders. For vendor accounts, we also use the owner name, business details and verified WhatsApp number to provide the vendor dashboard and recognize messages sent to Fetcha on WhatsApp.</p>
        <p>Your precise delivery location is shared only with the vendor when needed and the driver assigned to your delivery. When you search for an address, choose your current location, or view a driving route, the relevant search text or coordinates are sent to TomTom to provide address suggestions, area details, maps, and route information. TomTom may process this information under its own terms. Drivers can choose Navigate to open the destination in Google Maps or the device&apos;s default maps app. We do not sell your personal information.</p>
        <h2>Your data requests</h2>
        <p>You can request access to or deletion of your account data from the account page. Order, vendor, and payment records may be retained where required for legal and accounting purposes.</p>
        <Link href="/account/privacy" className="cm-button">Account and data requests</Link>
      </article>
    </main>
  </div>;
}
