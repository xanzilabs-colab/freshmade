import Link from "next/link";
import { CheckoutForm } from "@/components/customer/checkout-form";

export default function Checkout() {
  return <main className="mx-auto min-h-screen max-w-xl px-4 pb-8"><header className="flex h-14 items-center border-b border-[var(--line)]"><Link className="font-bold text-[var(--primary-700)]" href="/cart">← Cart</Link></header><h1 className="my-6 text-3xl font-black">Checkout</h1><CheckoutForm /></main>;
}
