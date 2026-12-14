"use client";

import Link from "next/link";
import Image from "next/image";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { startGoogleAuth } from "@/lib/supabase/google";
import { whatsappAuthEnabled } from "@/lib/whatsapp-auth";
import { PasswordInput } from "./password-input";

export function LoginPanel({ role, title }: { role: "vendor" | "driver" | "admin"; title: string }) {
  const isAdmin = role === "admin";
  const isDriver = role === "driver";
  const router = useRouter();
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [fullName, setFullName] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [businessEmail, setBusinessEmail] = useState("");
  const [vendorMode, setVendorMode] = useState<"sign_in" | "sign_up">("sign_in");
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [signupNotice, setSignupNotice] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).has("oauth")) {
      setError("Google sign-in could not be completed. Check your Google account and try again.");
    }
  }, []);

  async function google() {
    if (isAdmin) return;
    setBusy(true);
    setError("");
    try {
      await startGoogleAuth(role);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Google sign-in could not be started.");
      setBusy(false);
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (role === "vendor" && !whatsappAuthEnabled) return;
    setBusy(true);
    setError("");
    try {
      if (role === "vendor") {
        const signingUp = vendorMode === "sign_up";
        const endpoint = signingUp
          ? `/api/vendor/auth/signup/${sent ? "verify-code" : "request-code"}`
          : `/api/vendor/auth/${sent ? "verify-code" : "request-code"}`;
        const payload = sent
          ? signingUp
            ? { phone, code, fullName, businessName, email: businessEmail, privacyAccepted }
            : { phone, code }
          : { phone };
        const response = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const result = await response.json() as { error?: string; verified?: boolean; created?: boolean; needsSignup?: boolean };
        if (!response.ok) throw new Error(result.error ?? "Could not continue.");
        if (!sent) {
          setSent(true);
          if (!signingUp && result.needsSignup) {
            setVendorMode("sign_up");
            setSignupNotice("This number is not linked to an existing vendor. Enter your details below to start onboarding; the verification code has been sent.");
          }
        } else if (result.verified || result.created) {
          router.push("/vendor");
          router.refresh();
        }
      } else {
        const { error: authError } = await supabaseBrowser().auth.signInWithPassword({ email, password });
        if (authError) {
          throw new Error(isAdmin
            ? "Sign-in failed. Check the email and password, and confirm this admin account was seeded in the Supabase project used by this site."
            : "Email or password is incorrect.");
        }
        router.push(`/${role}`);
        router.refresh();
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not sign in.");
    } finally {
      setBusy(false);
    }
  }

  function changeVendorMode(mode: "sign_in" | "sign_up") {
    setVendorMode(mode);
    setSent(false);
    setCode("");
    setError("");
    setSignupNotice("");
  }

  return (
    <main className={isAdmin ? "admin-login-page" : role === "vendor" ? "vendor-centered-page vendor-auth-page" : isDriver ? "driver-login-page" : "vendor-centered-page grid min-h-screen place-items-center px-4 py-8"}>
      <div className={isAdmin ? "admin-login-layout" : role === "vendor" ? "vendor-auth-layout" : isDriver ? "w-full" : "w-full max-w-md"}>
        {isAdmin && <aside className="admin-login-intro">
          <Link href="/" className="admin-login-brand"><Image className="fetcha-auth-logo" src="/fetcha-assets/logo-white.png" alt="Fetcha" width={2314} height={584} priority /></Link>
          <div className="admin-login-copy">
            <small>Platform operations</small>
            <h2>Run your marketplace with confidence.</h2>
            <p>Review new vendors, monitor orders and keep your local food community moving.</p>
          </div>
          <div className="admin-login-permissions" aria-label="Admin tools">
            <span>Vendor reviews</span><span>Customer insights</span><span>Order operations</span>
          </div>
        </aside>}
        {role === "vendor" && <aside className="vendor-auth-story">
          <Link href="/" className="vendor-auth-brand"><Image className="fetcha-auth-logo" src="/fetcha-assets/logo-teal.png" alt="Fetcha" width={2314} height={584} priority /></Link>
          <p className="vendor-tag">{vendorMode === "sign_up" ? "For the makers" : "Your shop, all in one place"}</p>
          <h2>{vendorMode === "sign_up" ? <>Good food deserves<br />a place to <em>grow.</em></> : <>Your neighbourhood<br />shop starts <em>here.</em></>}</h2>
          <p className="vendor-auth-story-copy">{vendorMode === "sign_up"
            ? "Create your vendor account, add your menu and bring the good things you make to more neighbours."
            : "Sign in to manage your menu, keep orders moving and stay close to the people who love what you make."}</p>
          <div className="vendor-auth-note"><span className="vendor-auth-note-mark" aria-hidden="true">✓</span><span><strong>WhatsApp verified</strong><small>One trusted number connects your shop with your Fetcha conversations.</small></span></div>
          <div className="vendor-auth-board" aria-hidden="true"><span className="vendor-auth-board-kicker">Fresh from the neighbourhood</span><strong>Made with care.<br />Shared nearby.</strong><span className="vendor-auth-board-rule" /><small>MENU&nbsp;&nbsp; · &nbsp;&nbsp;ORDERS&nbsp;&nbsp; · &nbsp;&nbsp;PAYOUTS</small><span className="vendor-auth-board-sticker">Good<br />food!</span></div>
        </aside>}
        <section className={`${isAdmin ? "admin-login-card" : isDriver ? "driver-login-card" : `card vendor-auth-card w-full ${role === "vendor" ? "vendor-auth-form-card" : ""} p-6 sm:p-8`}`}>
        {isAdmin
          ? <Link href="/" className="admin-login-home">{"<"} <Image className="fetcha-auth-logo" src="/fetcha-assets/logo-teal.png" alt="Fetcha" width={2314} height={584} /></Link>
          : <Link href="/" className={isDriver ? "driver-login-home" : "font-bold text-[var(--primary-700)]"}>{"<"} <Image className="fetcha-auth-logo" src="/fetcha-assets/logo-teal.png" alt="Fetcha" width={2314} height={584} /></Link>}
        <p className={isAdmin ? "admin-login-kicker" : isDriver ? "driver-login-kicker" : "mt-8 text-sm font-bold uppercase tracking-widest text-[var(--primary-700)]"}>{isAdmin ? "Secure staff access" : `${role} portal`}</p>
        <h1 className={isDriver ? "driver-login-title" : "mt-2 text-3xl font-black"}>{role === "vendor" ? vendorMode === "sign_up" ? "Create your account" : title : title}</h1>
        <p className={isAdmin ? "admin-login-description" : isDriver ? "driver-login-description" : "mt-2 text-sm text-[var(--text-2)]"}>{role === "vendor" ? vendorMode === "sign_up" ? "Set up your shop account and verify the WhatsApp number you use to contact Fetcha." : "Sign in with the verified WhatsApp number linked to your business." : isAdmin ? "Sign in with your Fetcha administrator account." : "Use the staff account created for you."}</p>
        {role === "vendor" && (
          <div className="vendor-auth-modes" role="tablist" aria-label="Vendor account options">
            <button type="button" role="tab" aria-selected={vendorMode === "sign_in"} onClick={() => changeVendorMode("sign_in")}>Sign in</button>
            <button type="button" role="tab" aria-selected={vendorMode === "sign_up"} onClick={() => changeVendorMode("sign_up")}>Create an account</button>
          </div>
        )}
        {role === "vendor" && !whatsappAuthEnabled && <p className="fm-snackbar fm-snackbar--info" role="status">WhatsApp sign-in is disabled in this deployment. Use Google if your vendor account is already linked.</p>}
        {!isAdmin && <div className={isDriver ? "mt-5" : "mt-6"}>
          <button type="button" aria-busy={busy} disabled={busy} onClick={() => void google()} className={isDriver ? "driver-button w-full" : "btn btn-primary w-full"}>
            {busy ? "Please wait…" : "Continue with Google"}
          </button>
          <p className={isDriver ? "mt-3 text-center text-xs text-[var(--muted)]" : "mt-3 text-center text-xs text-[var(--muted)]"}>OR USE YOUR EXISTING SIGN-IN</p>
        </div>}
        <form className={isDriver ? "driver-login-form" : "mt-6 space-y-4"} onSubmit={submit}>
          {role === "vendor" ? <>
            {vendorMode === "sign_up" && <>
              <label className="block text-sm font-semibold">Your name<input className="field mt-1" required autoComplete="name" minLength={2} maxLength={80} value={fullName} onChange={(event) => setFullName(event.target.value)} /></label>
              <label className="block text-sm font-semibold">Business name<input className="field mt-1" required autoComplete="organization" minLength={2} maxLength={60} value={businessName} onChange={(event) => setBusinessName(event.target.value)} /></label>
              <label className="block text-sm font-semibold">Business email <span className="font-normal text-[var(--muted)]">(optional)</span><input className="field mt-1" type="email" autoComplete="email" maxLength={254} value={businessEmail} onChange={(event) => setBusinessEmail(event.target.value)} /></label>
            </>}
            <label className="block text-sm font-semibold">WhatsApp number<input className="field mt-1" required readOnly={sent} type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="082 123 4567" /></label>
            {sent && <label className="block text-sm font-semibold">6-digit WhatsApp code<input className="field mt-1 text-center text-xl tracking-[.3em]" required inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} /></label>}
            {signupNotice && <p role="status" className="rounded-xl bg-[var(--primary-50)] p-3 text-sm text-[var(--primary-800)]">{signupNotice}</p>}
            {!sent && <p className="text-xs text-[var(--muted)]">{vendorMode === "sign_up" ? "We’ll send a one-time verification code to this WhatsApp number." : "If this number has a vendor account, a sign-in code is on its way."}</p>}
            {vendorMode === "sign_up" && <label className="vendor-consent"><input type="checkbox" required checked={privacyAccepted} onChange={(event) => setPrivacyAccepted(event.target.checked)} /><span>I agree to the <Link href="/privacy">privacy notice</Link> and understand this verified number will identify my Fetcha vendor and WhatsApp conversations.</span></label>}
            {sent && <button type="button" className="vendor-auth-change" disabled={busy} onClick={() => { setSent(false); setCode(""); }}>Change number or resend code</button>}
          </> : <>
            <label className={isDriver ? undefined : "block text-sm font-semibold"}>Email<input className={isDriver ? "driver-field" : "field mt-1"} required type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
            <label className={isDriver ? undefined : "block text-sm font-semibold"}>Password<PasswordInput className={isDriver ? "driver-field" : "field"} wrapperClassName="mt-1" required autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>
          </>}
          {error && <p role="alert" className="fm-snackbar fm-snackbar--error">{error}</p>}
          <button aria-busy={busy} disabled={busy || (role === "vendor" && !whatsappAuthEnabled)} className={isDriver ? "driver-button" : "btn btn-primary w-full"}>{busy ? "Please wait…" : role === "vendor" && !whatsappAuthEnabled ? "WhatsApp sign-in unavailable" : role === "vendor" ? sent ? vendorMode === "sign_up" ? "Create vendor account" : "Verify and sign in" : vendorMode === "sign_up" ? "Send verification code" : "Send WhatsApp code" : "Sign in"}</button>
        </form>
        {isAdmin
          ? <p className="admin-login-help">Private staff portal. If you have the right credentials but still cannot sign in, ensure this account was seeded in the same Supabase project used by this deployment.</p>
          : <p className={isDriver ? "driver-login-footer" : "mt-6 border-t border-[var(--line)] pt-4 text-xs text-[var(--muted)]"}>{role === "vendor" ? vendorMode === "sign_up" ? "Already have a vendor account? Choose Sign in above." : "Your vendor dashboard and shop information are private to your account." : "Private staff portal. There is no public registration for this app."}</p>}
        </section>
      </div>
    </main>
  );
}
