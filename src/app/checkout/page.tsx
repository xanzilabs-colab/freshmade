import { CheckoutForm } from "@/components/customer/checkout-form";
import { CustomerHeader } from "@/components/customer/customer-header";

export default function Checkout() {
  return <div className="customer-app cm-checkout-app">
    <CustomerHeader backHref="/cart" backLabel="Cart" />
    <main className="cm-page cm-checkout-page">
      <div className="cm-page-heading"><p className="cm-eyebrow">ALMOST THERE</p><h1>Checkout</h1><p>Choose how you would like to receive your order.</p></div>
      <CheckoutForm />
    </main>
  </div>;
}
