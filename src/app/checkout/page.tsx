import Link from "next/link";
import { CheckoutForm } from "@/components/customer/checkout-form";
import { CustomerHeader } from "@/components/customer/customer-header";

export default function Checkout() {
  return <div className="customer-app cm-checkout-app">
    <CustomerHeader />
    <main className="cm-page cm-checkout-page">
      <Link className="cm-page-back" href="/cart"><span aria-hidden>{"<"}</span> Back</Link>
      <div className="cm-page-heading"><h1>Checkout</h1></div>
      <CheckoutForm />
    </main>
  </div>;
}
