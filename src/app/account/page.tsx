"use client";

import Link from "next/link";
import { useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { CustomerSession } from "@/components/customer/cart-store";

export default function Account() {
  const [message, setMessage] = useState("");
  async function requestDeletion() {
    const okay = window.confirm("Request deletion of your account data? Some order records may need to be retained for legal reasons.");
    if (!okay) return;
    const response = await fetch("/api/account/delete", { method: "POST" });
    const result = await response.json() as { error?: string };
    if (!response.ok) setMessage(result.error ?? "Could not submit your request.");
    else setMessage("Your data deletion request has been recorded.");
  }
  async function signOut() {
    if (!window.confirm("You will lose this order history unless you verified your WhatsApp number. Sign out?")) return;
    await supabaseBrowser().auth.signOut();
    window.location.assign("/");
  }
  return <><CustomerSession /><main className="mx-auto min-h-screen max-w-xl px-4 py-8 pb-40"><Link className="font-bold text-[var(--primary-700)]" href="/">← Freshamade</Link><h1 className="my-7 text-3xl font-black">Your account</h1><section className="card p-5"><h2 className="font-bold">Your details</h2><p className="mt-2 text-sm text-[var(--text-2)]">Your name and WhatsApp number are saved with your orders.</p><Link className="btn btn-secondary mt-4 w-full" href="/account/profile">Profile</Link><Link className="btn btn-secondary mt-3 w-full" href="/account/addresses">Saved addresses</Link><Link className="btn btn-secondary mt-3 w-full" href="/account/notifications">Notifications</Link><Link className="mt-4 block text-center text-sm font-bold underline" href="/account/sign-in">Sign in or save my account</Link></section><section className="card mt-4 p-5"><h2 className="font-bold">Privacy and data</h2><Link className="mt-3 block text-sm underline" href="/account/privacy">Manage my data</Link><Link className="mt-3 block text-sm underline" href="/privacy">Read the privacy notice</Link><button className="mt-4 text-sm font-bold text-[var(--danger)] underline" onClick={requestDeletion}>Request account deletion</button>{message && <p className="mt-3 text-sm">{message}</p>}</section><button className="btn btn-secondary mt-5 w-full" onClick={signOut}>Sign out</button></main></>;
}
