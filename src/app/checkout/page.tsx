import Link from "next/link";
import { CheckoutForm } from "@/components/customer/checkout-form";
import { CustomerHeader } from "@/components/customer/customer-header";

export default function Checkout() {
  return <div className="customer-app cm-checkout-app">
    <CustomerHeader />
    <main className="cm-page cm-checkout-page">
      <Link className="cm-page-back" href="/cart">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg> Back
      </Link>
      <div className="cm-page-heading cm-co-heading"><h1>Checkout</h1></div>
      <CheckoutForm />
    </main>
  </div>;
}