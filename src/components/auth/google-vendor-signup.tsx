"use client";

import Link from "next/link";
import Image from "next/image";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { VendorSignupCategoryFields } from "./vendor-signup-category-fields";
import { publicAppUrl } from "@/lib/public-app-url";

export function GoogleVendorSignup() {
  const router = useRouter();
  const [fullName, setFullName] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [mainCategoryId, setMainCategoryId] = useState("");
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
  const [email, setEmail] = useState("");
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function loadAccount() {
      try {
        const supabase = supabaseBrowser();
        const { data: { user }, error: userError } = await supabase.auth.getUser();
        if (userError || !user) throw new Error("Sign in before completing vendor registration.");
        const { data: profile, error: profileError } = await supabase.from("profiles")
          .select("role,full_name").eq("id", user.id).maybeSingle();
        if (profileError) throw new Error("Could not load your account. Sign in again.");
        if (profile?.role === "vendor") {
          router.replace("/vendor");
          router.refresh();
          return;
        }
        if (profile?.role !== "customer") throw new Error("This account cannot be used to create a vendor shop.");
        if (!user.email) throw new Error("Add an email address to your account before creating a vendor shop.");
        if (!user.email_confirmed_at) throw new Error("Confirm your email address before creating a vendor shop.");
        if (!active) return;
        setEmail(user.email);
        setFullName(String(profile.full_name ?? user.user_metadata.full_name ?? ""));
        setBusinessName(String(user.user_metadata.business_name ?? ""));
        setReady(true);
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : "Could not verify your account. Sign in again.");
      }
    }
    void loadAccount();
    return () => { active = false; };
  }, [router]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/vendor/auth/complete-signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fullName, businessName, mainCategoryId, categoryIds, privacyAccepted }),
      });
      const result = await response.json() as { error?: string; created?: boolean };
      if (!response.ok) throw new Error(result.error ?? "Could not create your vendor account.");
      if (!result.created) throw new Error("Vendor registration did not complete.");
      router.replace("/vendor");
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not continue.");
    } finally {
      setBusy(false);
    }
  }

  return <main className="vendor-centered-page grid min-h-screen place-items-center px-4 py-8">
    <section className="card w-full max-w-lg p-6 sm:p-8">
      <Link href="/order" aria-label="Fetcha home"><Image className="fetcha-auth-logo" src="/fetcha-assets/logo-primary.png" alt="Fetcha" width={2314} height={584} /></Link>
      <Link href="/vendor/login" className="text-sm font-bold text-[var(--primary-700)]">{"<"} Vendor sign in</Link>
      <p className="mt-8 text-sm font-bold uppercase tracking-widest text-[var(--primary-700)]">Vendor account</p>
      <h1 className="mt-2 text-3xl font-black">Finish setting up your shop</h1>
      <p className="mt-2 text-sm text-[var(--text-2)]">Use your confirmed email account to create your shop. You can connect WhatsApp or Google later from Sign-in methods.</p>
      <form className="mt-6 space-y-4" onSubmit={(event) => void submit(event)}>
        <label className="block text-sm font-semibold">Account email<input className="field mt-1" type="email" autoComplete="email" value={email} readOnly /></label>
        <label className="block text-sm font-semibold">Your name<input className="field mt-1" required autoComplete="name" minLength={2} maxLength={80} value={fullName} onChange={(event) => setFullName(event.target.value)} /></label>
        <label className="block text-sm font-semibold">Business name<input className="field mt-1" required autoComplete="organization" minLength={2} maxLength={60} value={businessName} onChange={(event) => setBusinessName(event.target.value)} /></label>
        <VendorSignupCategoryFields value={mainCategoryId} onChange={(categoryId) => {
          setMainCategoryId(categoryId);
          setCategoryIds([]);
        }} categoryIds={categoryIds} onCategoryIdsChange={setCategoryIds} />
        <label className="vendor-consent"><input type="checkbox" required checked={privacyAccepted} onChange={(event) => setPrivacyAccepted(event.target.checked)} /><span>I agree to the <Link href={publicAppUrl("/#/privacy/vendors")}>vendor privacy notice</Link> and consent to using these details to set up my shop.</span></label>
        {error && <p role="alert" className="fm-snackbar fm-snackbar--error">{error}</p>}
        <button aria-busy={busy} disabled={busy || !ready || !privacyAccepted || !mainCategoryId} className="btn btn-primary w-full">{busy ? "Please wait…" : "Finish vendor setup"}</button>
      </form>
    </section>
  </main>;
}
