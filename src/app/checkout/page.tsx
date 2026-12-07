import { CheckoutForm } from "@/components/customer/checkout-form";
import { CustomerHeader } from "@/components/customer/customer-header";

export default function Checkout() {
  return <div className="customer-app cm-checkout-app">
    <CustomerHeader backHref="/cart" backLabel="Cart" />
    <main className="cm-page cm-checkout-page">
      <div className="cm-page-heading"><h1>Checkout</h1></div>
      <CheckoutForm />
    </main>
  </div>;
}
