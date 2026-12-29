"use client";

import Link from "next/link";
import Image from "next/image";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { startGoogleAuth } from "@/lib/supabase/google";
import { appAuthCallbackUrl } from "@/lib/supabase/auth-callback-url";
import { googleSignInEnabled } from "@/lib/google-sign-in";
import { whatsappAuthEnabled } from "@/lib/whatsapp-auth";
import { publicAppUrl } from "@/lib/public-app-url";
import { PasswordInput } from "./password-input";
import { VendorSignupCategoryFields } from "./vendor-signup-category-fields";

export function LoginPanel({ role, title }: { role: "vendor" | "driver" | "admin"; title: string }) {
  const isAdmin = role === "admin";
  const isDriver = role === "driver";
  const router = useRouter();
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [fullName, setFullName] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [mainCategoryId, setMainCategoryId] = useState("");
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
  const [businessEmail, setBusinessEmail] = useState("");
  const [vendorMode, setVendorMode] = useState<"sign_in" | "sign_up">("sign_in");
  const [vendorMethod, setVendorMethod] = useState<"whatsapp" | "email_password" | "email_code">("whatsapp");
  const [driverMethod, setDriverMethod] = useState<"email_password" | "whatsapp">("whatsapp");
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [emailSignupPending, setEmailSignupPending] = useState(false);
  const [sent, setSent] = useState(false);
  const [whatsappFallbackUrl, setWhatsappFallbackUrl] = useState("");
  const [whatsappSignupFallback, setWhatsappSignupFallback] = useState(false);
  const [error, setError] = useState("");
  const [signupNotice, setSignupNotice] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const oauth = new URLSearchParams(window.location.search).get("oauth");
    if (oauth) {
      setError(oauth === "retry"
        ? "Your sign-in session expired before returning. Please try again in this browser."
        : "Sign-in could not be completed. Please try again or choose another sign-in method.");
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

  async function finishVendorEmailAuth() {
    const supabase = supabaseBrowser();
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError || !user) throw new Error("Could not verify your account. Sign in again.");
    const { data: profile, error: profileError } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
    if (profileError) throw new Error("Could not load your account. Try again.");
    if (profile?.role === "vendor") {
      router.replace("/vendor");
    } else if (profile?.role === "customer") {
      router.replace("/vendor/google-signup");
    } else {
      throw new Error("This account cannot be used to create or access a vendor shop.");
    }
    router.refresh();
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (role === "vendor") {
        const signingUp = vendorMode === "sign_up";
        const supabase = supabaseBrowser();
        const useEmailPassword = vendorMethod === "email_password";
        if (vendorMethod === "whatsapp" && !useEmailPassword) {
          if (!whatsappAuthEnabled) throw new Error("WhatsApp verification is unavailable in this deployment.");
          const endpoint = signingUp
            ? `/api/vendor/auth/signup/${sent ? "verify-code" : "request-code"}`
            : `/api/vendor/auth/${sent ? "verify-code" : "request-code"}`;
          const payload = sent
            ? signingUp
              ? { phone, code, fullName, businessName, mainCategoryId, categoryIds, email: businessEmail, privacyAccepted }
              : { phone, code }
            : { phone };
          const response = await fetch(endpoint, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });
          const result = await response.json() as {
            error?: string;
            code?: string;
            whatsappUrl?: string;
            verified?: boolean;
            created?: boolean;
            needsSignup?: boolean;
            session?: { access_token: string; refresh_token: string };
          };
          if (!response.ok) {
            if (!sent && (result.code === "whatsapp_window_closed" || result.code === "whatsapp_window_closed_signup") && result.whatsappUrl) {
              const isSignupFallback = result.code === "whatsapp_window_closed_signup";
              setWhatsappFallbackUrl(result.whatsappUrl);
              setWhatsappSignupFallback(isSignupFallback);
              setSignupNotice(isSignupFallback
                ? "The WhatsApp window is closed. Send REGISTER to Fetcha and follow the prompts to set up your vendor account."
                : "The 24-hour WhatsApp window is closed. Send LOGIN to Fetcha, then enter the code sent to your chat.");
              return;
            }
            throw new Error(result.error ?? "Could not continue.");
          }
          if (!sent) {
            setWhatsappFallbackUrl("");
            setWhatsappSignupFallback(false);
            if (!signingUp && result.needsSignup) {
              setSignupNotice("There isn’t a vendor account linked to this WhatsApp number yet. Choose “Create an account” above to sign up.");
              return;
            }
            setSent(true);
            if (signingUp) setSignupNotice("A verification code has been sent. Enter your details below to create your vendor account.");
          } else if (result.verified && !signingUp) {
            if (!result.session) throw new Error("Sign-in succeeded, but no session was returned. Request a new code.");
            const { error: sessionError } = await supabase.auth.setSession(result.session);
            if (sessionError) throw new Error("Could not establish your sign-in session. Request a new code.");
            const { data: { user }, error: userError } = await supabase.auth.getUser();
            if (userError || !user) throw new Error("Could not verify your sign-in session. Please try again.");
            window.location.replace("/vendor");
            return;
          } else if (result.created) {
            router.push("/vendor");
            router.refresh();
          }
        } else if (useEmailPassword) {
          const normalizedEmail = email.trim().toLowerCase();
          const callbackUrl = appAuthCallbackUrl("vendor");
          if (signingUp && emailSignupPending) {
            const { error: resendError } = await supabase.auth.resend({
              type: "signup",
              email: normalizedEmail,
              options: { emailRedirectTo: callbackUrl.toString() },
            });
            if (resendError) throw resendError;
            setSignupNotice("A new confirmation email is on its way.");
          } else if (signingUp) {
            const { data, error: signupError } = await supabase.auth.signUp({
              email: normalizedEmail,
              password,
              options: {
                emailRedirectTo: callbackUrl.toString(),
                data: { full_name: fullName, business_name: businessName },
              },
            });
            if (signupError) throw signupError;
            if (data.session) {
              await finishVendorEmailAuth();
            } else {
              setEmailSignupPending(true);
              setSignupNotice("Check your email to confirm your address. The confirmation link will return you here to finish setting up your shop.");
            }
          } else {
            const { error: authError } = await supabase.auth.signInWithPassword({ email: normalizedEmail, password });
            if (authError) throw new Error("Email or password is incorrect.");
            await finishVendorEmailAuth();
          }
        } else {
          const normalizedEmail = email.trim().toLowerCase();
          if (!sent) {
            const { error: codeError } = await supabase.auth.signInWithOtp({
              email: normalizedEmail,
              options: {
                shouldCreateUser: signingUp,
                emailRedirectTo: appAuthCallbackUrl("vendor").toString(),
                ...(signingUp ? { data: { full_name: fullName, business_name: businessName } } : {}),
              },
            });
            if (codeError) throw codeError;
            setSent(true);
            setSignupNotice(signingUp
              ? "A verification code has been sent to your email."
              : "If this email has an account, a sign-in code is on its way.");
          } else {
            const { error: verifyError } = await supabase.auth.verifyOtp({
              email: normalizedEmail,
              token: code,
              type: "email",
            });
            if (verifyError) throw verifyError;
            await finishVendorEmailAuth();
          }
        }
      } else {
        if (isDriver && driverMethod === "whatsapp") {
          if (!whatsappAuthEnabled) throw new Error("WhatsApp verification is unavailable in this deployment.");
          const response = await fetch(`/api/driver/auth/${sent ? "verify-code" : "request-code"}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(sent ? { phone, code } : { phone }),
          });
          const result = await response.json() as { error?: string; verified?: boolean; requiresWhatsAppLogin?: boolean };
          if (!response.ok) throw new Error(result.error ?? "Could not continue.");
          if (result.requiresWhatsAppLogin) {
            setError("This number is not linked to an eligible driver account. Contact Fetcha support.");
          } else if (result.verified) {
            router.push("/driver");
            router.refresh();
          } else {
            setSent(true);
            setSignupNotice("A sign-in code has been sent to your WhatsApp.");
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
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not sign in.");
    } finally {
      setBusy(false);
    }
  }

  function changeVendorMode(mode: "sign_in" | "sign_up") {
    setVendorMode(mode);
    setVendorMethod(mode === "sign_up" ? "email_password" : "whatsapp");
    setPrivacyAccepted(false);
    setSent(false);
    setCode("");
    setWhatsappFallbackUrl("");
    setWhatsappSignupFallback(false);
    setError("");
    setSignupNotice("");
  }

  function changeVendorMethod(method: "whatsapp" | "email_password" | "email_code") {
    setVendorMethod(method);
    setPrivacyAccepted(false);
    setSent(false);
    setCode("");
    setWhatsappFallbackUrl("");
    setWhatsappSignupFallback(false);
    setError("");
    setSignupNotice("");
  }

  const useEmailPassword = vendorMethod === "email_password";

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
          <Link href="/" className="vendor-auth-brand"><Image className="fetcha-auth-logo" src="/fetcha-assets/logo-primary.png" alt="Fetcha" width={2314} height={584} priority /></Link>
          <p className="vendor-tag">{vendorMode === "sign_up" ? "For the makers" : "Your shop, all in one place"}</p>
          <h2>{vendorMode === "sign_up" ? <>Good food deserves<br />a place to <em>grow.</em></> : <>Your neighbourhood<br />shop starts <em>here.</em></>}</h2>
          <p className="vendor-auth-story-copy">{vendorMode === "sign_up"
            ? "Create your vendor account, add your menu and bring the good things you make to more neighbours."
            : "Sign in to manage your menu, keep orders moving and stay close to the people who love what you make."}</p>
          <div className="vendor-auth-note"><span className="vendor-auth-note-mark" aria-hidden="true">✓</span><span><strong>Connect on your terms</strong><small>Create your shop with email, then link WhatsApp or Google whenever you are ready.</small></span></div>
          <div className="vendor-auth-board" aria-hidden="true"><span className="vendor-auth-board-kicker">Fresh from the neighbourhood</span><strong>Made with care.<br />Shared nearby.</strong><span className="vendor-auth-board-rule" /><small>MENU&nbsp;&nbsp; · &nbsp;&nbsp;ORDERS&nbsp;&nbsp; · &nbsp;&nbsp;PAYOUTS</small><span className="vendor-auth-board-sticker">Good<br />food!</span></div>
        </aside>}
        <section className={`${isAdmin ? "admin-login-card" : isDriver ? "driver-login-card" : `card vendor-auth-card w-full ${role === "vendor" ? "vendor-auth-form-card" : ""} p-6 sm:p-8`}`}>
        {isAdmin
          ? <Link href="/" className="admin-login-home">{"<"} <Image className="fetcha-auth-logo" src="/fetcha-assets/logo-primary.png" alt="Fetcha" width={2314} height={584} /></Link>
          : <Link href="/" className={isDriver ? "driver-login-home" : "font-bold text-[var(--primary-700)]"}>{"<"} <Image className="fetcha-auth-logo" src="/fetcha-assets/logo-primary.png" alt="Fetcha" width={2314} height={584} /></Link>}
        <p className={isAdmin ? "admin-login-kicker" : isDriver ? "driver-login-kicker" : "mt-8 text-sm font-bold uppercase tracking-widest text-[var(--primary-700)]"}>{isAdmin ? "Secure staff access" : `${role} portal`}</p>
        <h1 className={isDriver ? "driver-login-title" : "mt-2 text-3xl font-black"}>{role === "vendor" ? vendorMode === "sign_up" ? "Create your account" : title : title}</h1>
        <p className={isAdmin ? "admin-login-description" : isDriver ? "driver-login-description" : "mt-2 text-sm text-[var(--text-2)]"}>{role === "vendor" ? vendorMode === "sign_up" ? "Create your account with email and add your shop details. WhatsApp is optional and can be linked later." : "Sign in with WhatsApp, email and password, or an email code." : isAdmin ? "Sign in with your Fetcha administrator account." : "Sign in with a WhatsApp code, or use email and password if you have them."}</p>
        {role === "vendor" && (
          <div className="vendor-auth-modes" role="tablist" aria-label="Vendor account options">
            <button type="button" role="tab" aria-selected={vendorMode === "sign_in"} onClick={() => changeVendorMode("sign_in")}>Sign in</button>
            <button type="button" role="tab" aria-selected={vendorMode === "sign_up"} onClick={() => changeVendorMode("sign_up")}>Create an account</button>
          </div>
        )}
        {role === "vendor" && <div className="vendor-auth-modes" role="tablist" aria-label={vendorMode === "sign_up" ? "Vendor account creation method" : "Vendor sign-in method"}>
          <button type="button" role="tab" aria-selected={vendorMethod === "email_password"} onClick={() => changeVendorMethod("email_password")}>Email &amp; password</button>
          {vendorMode === "sign_in" && <button type="button" role="tab" aria-selected={vendorMethod === "email_code"} onClick={() => changeVendorMethod("email_code")}>Email code</button>}
          <button type="button" role="tab" aria-selected={vendorMethod === "whatsapp"} onClick={() => changeVendorMethod("whatsapp")}>WhatsApp</button>
        </div>}
        {role === "vendor" && vendorMethod === "whatsapp" && !whatsappAuthEnabled && <p className="fm-snackbar fm-snackbar--info" role="status">WhatsApp verification is unavailable in this deployment. You can still use email or Google.</p>}
        {isDriver && <div className="vendor-auth-modes driver-auth-modes" role="tablist" aria-label="Driver sign-in method">
          <button type="button" role="tab" aria-selected={driverMethod === "email_password"} onClick={() => { setDriverMethod("email_password"); setSent(false); setCode(""); setError(""); setSignupNotice(""); }}>Email &amp; password</button>
          <button type="button" role="tab" aria-selected={driverMethod === "whatsapp"} onClick={() => { setDriverMethod("whatsapp"); setSent(false); setCode(""); setError(""); setSignupNotice(""); }}>WhatsApp code</button>
        </div>}
        {isDriver && driverMethod === "whatsapp" && !whatsappAuthEnabled && <p className="fm-snackbar fm-snackbar--info" role="status">WhatsApp verification is unavailable in this deployment. Use email and password instead.</p>}
        {!isAdmin && googleSignInEnabled() && <div className={isDriver ? "mt-5" : "mt-6"}>
          <button type="button" aria-busy={busy} disabled={busy} onClick={() => void google()} className={isDriver ? "driver-button w-full" : "btn btn-primary w-full"}>
            {busy ? "Please wait…" : "Continue with Google"}
          </button>
          <p className={isDriver ? "mt-3 text-center text-xs text-[var(--muted)]" : "mt-3 text-center text-xs text-[var(--muted)]"}>OR USE YOUR EXISTING SIGN-IN</p>
          {error && role !== "vendor" && <p role="alert" className="fm-snackbar fm-snackbar--error">{error}</p>}
        </div>}
        <form className={isDriver ? "driver-login-form" : "mt-6 space-y-4"} onSubmit={submit}>
          {role === "vendor" ? <>
            {vendorMode === "sign_up" && <>
              <label className="block text-sm font-semibold">Your name<input className="field mt-1" required autoComplete="name" minLength={2} maxLength={80} value={fullName} onChange={(event) => setFullName(event.target.value)} /></label>
              <label className="block text-sm font-semibold">Business name<input className="field mt-1" required autoComplete="organization" minLength={2} maxLength={60} value={businessName} onChange={(event) => setBusinessName(event.target.value)} /></label>
            </>}
            {vendorMode === "sign_up" && vendorMethod === "whatsapp" && <VendorSignupCategoryFields value={mainCategoryId} onChange={(categoryId) => {
              setMainCategoryId(categoryId);
              setCategoryIds([]);
            }} categoryIds={categoryIds} onCategoryIdsChange={setCategoryIds} />}
            {vendorMethod === "whatsapp" ? <>
              {vendorMode === "sign_up" && <label className="block text-sm font-semibold">Business email <span className="font-normal text-[var(--muted)]">(optional)</span><input className="field mt-1" type="email" autoComplete="email" maxLength={254} value={businessEmail} onChange={(event) => setBusinessEmail(event.target.value)} /></label>}
              <label className="block text-sm font-semibold">WhatsApp number<input className="field mt-1" required readOnly={sent} type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="082 123 4567" /></label>
              {sent && <label className="block text-sm font-semibold">6-digit WhatsApp code<input className="field mt-1 text-center text-xl tracking-[.3em]" required autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} /></label>}
              {!sent && <p className="text-xs text-[var(--muted)]">{vendorMode === "sign_up" ? "We’ll send a one-time verification code to this WhatsApp number." : "If this number has a vendor account, a sign-in code is on its way."}</p>}
              {vendorMode === "sign_up" && <label className="vendor-consent"><input type="checkbox" required checked={privacyAccepted} onChange={(event) => setPrivacyAccepted(event.target.checked)} /><span>I agree to the <Link href={publicAppUrl("/#/privacy/vendors")} target="_blank">vendor privacy notice</Link> and understand this verified number will identify my Fetcha vendor and WhatsApp conversations.</span></label>}
              {sent && <button type="button" className="vendor-auth-change" disabled={busy} onClick={() => { setSent(false); setCode(""); }}>Change number or resend code</button>}
              {whatsappFallbackUrl && <a className="vendor-auth-change" href={whatsappFallbackUrl} target="_blank" rel="noopener noreferrer">
                {whatsappSignupFallback ? "Open WhatsApp to register" : "Open WhatsApp to get your sign-in code"}
              </a>}
              {whatsappFallbackUrl && !whatsappSignupFallback && <button type="button" className="vendor-auth-change" disabled={busy} onClick={() => {
                setWhatsappFallbackUrl("");
                setSent(true);
                setSignupNotice("Send LOGIN to Fetcha in WhatsApp. Your sign-in code will arrive in that chat.");
              }}>I sent LOGIN — enter my code</button>}
              {whatsappFallbackUrl && whatsappSignupFallback && <button type="button" className="vendor-auth-change" disabled={busy} onClick={() => {
                changeVendorMethod("email_password");
              }}>Use email signup instead</button>}
            </> : <>
              <label className="block text-sm font-semibold">Email<input className="field mt-1" required type="email" autoComplete="email" maxLength={254} value={email} onChange={(event) => { setEmail(event.target.value); setEmailSignupPending(false); }} /></label>
              {useEmailPassword && <label className="block text-sm font-semibold">Password<PasswordInput className="field" wrapperClassName="mt-1" required minLength={8} autoComplete={vendorMode === "sign_up" ? "new-password" : "current-password"} value={password} onChange={(event) => setPassword(event.target.value)} /></label>}
              {vendorMethod === "email_code" && sent && <label className="block text-sm font-semibold">6-digit email code<input className="field mt-1 text-center text-xl tracking-[.3em]" required inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} /></label>}
              {vendorMode === "sign_up" && (useEmailPassword || vendorMethod === "email_code") && <label className="vendor-consent"><input type="checkbox" required checked={privacyAccepted} onChange={(event) => setPrivacyAccepted(event.target.checked)} /><span>I agree to the <Link href={publicAppUrl("/#/privacy/vendors")} target="_blank">vendor privacy notice</Link> and consent to using these details to set up my shop.</span></label>}
              {vendorMethod === "email_code" && sent && <button type="button" className="vendor-auth-change" disabled={busy} onClick={() => { setSent(false); setCode(""); }}>Change email or send another code</button>}
            </>}
            {signupNotice && <p role="status" className="rounded-xl bg-[var(--primary-50)] p-3 text-sm text-[var(--primary-800)]">{signupNotice}</p>}
            {error && <p role="alert" className="fm-snackbar fm-snackbar--error">{error}</p>}
          </> : isDriver && driverMethod === "whatsapp" ? <>
            <label>WhatsApp number<input className="driver-field" required readOnly={sent} type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="082 123 4567" /></label>
            {sent && <label>6-digit WhatsApp code<input className="driver-field text-center text-xl tracking-[.3em]" required autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} /></label>}
            {!sent && <p className="text-xs text-[var(--muted)]">Use the verified WhatsApp number registered to your driver account.</p>}
            {sent && <button type="button" className="vendor-auth-change" disabled={busy} onClick={() => { setSent(false); setCode(""); setError(""); }}>Change number or resend code</button>}
          </> : <>
            <label className={isDriver ? undefined : "block text-sm font-semibold"}>Email<input className={isDriver ? "driver-field" : "field mt-1"} required type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
            <label className={isDriver ? undefined : "block text-sm font-semibold"}>Password<PasswordInput className={isDriver ? "driver-field" : "field"} wrapperClassName="mt-1" required autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>
          </>}
          {signupNotice && isDriver && <p role="status" className="fm-snackbar fm-snackbar--info">{signupNotice}</p>}
          {isAdmin && error && <p role="alert" className="fm-snackbar fm-snackbar--error">{error}</p>}
          {!whatsappSignupFallback && <button aria-busy={busy} disabled={busy || (role === "vendor" && vendorMode === "sign_up" && !privacyAccepted) || (role === "vendor" && vendorMode === "sign_up" && vendorMethod === "whatsapp" && !mainCategoryId) || (role === "vendor" && vendorMethod === "whatsapp" && !whatsappAuthEnabled) || (isDriver && driverMethod === "whatsapp" && !whatsappAuthEnabled)} className={isDriver ? "driver-button" : "btn btn-primary w-full"}>{busy ? "Please wait…" : role === "vendor" ? vendorMethod === "whatsapp" ? sent ? vendorMode === "sign_up" ? "Finish vendor signup" : "Verify and sign in" : vendorMode === "sign_up" ? "Send verification code" : "Send WhatsApp code" : vendorMethod === "email_password" ? emailSignupPending ? "Resend confirmation email" : vendorMode === "sign_up" ? "Create account with email" : "Sign in with email" : sent ? "Verify email code" : vendorMode === "sign_up" ? "Send signup code" : "Send sign-in code" : isDriver && driverMethod === "whatsapp" ? sent ? "Verify and sign in" : "Send WhatsApp code" : "Sign in"}</button>}
        </form>
        {isAdmin
          ? <p className="admin-login-help">Private staff portal. If you have the right credentials but still cannot sign in, ensure this account was seeded in the same Supabase project used by this deployment.</p>
          : <p className={isDriver ? "driver-login-footer" : "mt-6 border-t border-[var(--line)] pt-4 text-xs text-[var(--muted)]"}>{role === "vendor" ? vendorMode === "sign_up" ? "Already have a vendor account? Choose Sign in above." : "Your vendor dashboard and shop information are private to your account." : isDriver ? "Use the email and password or verified WhatsApp number provided for your driver account." : "Private staff portal. There is no public registration for this app."}</p>}
        </section>
      </div>
    </main>
  );
}
