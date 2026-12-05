"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/browser";

export function LoginPanel({ role, title }: { role: "vendor" | "driver" | "admin"; title: string }) {
  const router = useRouter();
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (role === "vendor") {
        const response = await fetch(`/api/${role}/auth/${sent ? "verify-code" : "request-code"}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(sent ? { phone, code } : { phone }),
        });
        const result = await response.json() as { error?: string; verified?: boolean };
        if (!response.ok) throw new Error(result.error ?? "Could not sign in.");
        if (!sent) {
          setSent(true);
        } else if (result.verified) {
          router.push("/vendor");
          router.refresh();
        }
      } else {
        const { error: authError } = await supabaseBrowser().auth.signInWithPassword({ email, password });
        if (authError) throw new Error("Email or password is incorrect.");
        router.push(`/${role}`);
        router.refresh();
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not sign in.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-screen place-items-center px-4 py-8">
      <section className="card w-full max-w-md p-6 sm:p-8">
        <Link href="/" className="font-bold text-[var(--primary-700)]">← Freshamade</Link>
        <p className="mt-8 text-sm font-bold uppercase tracking-widest text-[var(--primary-700)]">{role} portal</p>
        <h1 className="mt-2 text-3xl font-black">{title}</h1>
        <p className="mt-2 text-sm text-[var(--text-2)]">{role === "vendor" ? "Sign in with the WhatsApp number linked to your business." : "Use the staff account created for you."}</p>
        <form className="mt-6 space-y-4" onSubmit={submit}>
          {role === "vendor" ? <>
            <label className="block text-sm font-semibold">WhatsApp number<input className="field mt-1" required type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="082 123 4567" /></label>
            {sent && <label className="block text-sm font-semibold">6-digit WhatsApp code<input className="field mt-1 text-center text-xl tracking-[.3em]" required inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} /></label>}
            {!sent && <p className="text-xs text-[var(--muted)]">If this number has a vendor account, a code is on its way.</p>}
          </> : <>
            <label className="block text-sm font-semibold">Email<input className="field mt-1" required type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
            <label className="block text-sm font-semibold">Password<input className="field mt-1" required type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>
          </>}
          {error && <p role="alert" className="rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]">{error}</p>}
          <button disabled={busy} className="btn btn-primary w-full">{busy ? "Please wait…" : role === "vendor" ? sent ? "Verify and sign in" : "Send WhatsApp code" : "Sign in"}</button>
        </form>
        <p className="mt-6 border-t border-[var(--line)] pt-4 text-xs text-[var(--muted)]">Private staff portal. There is no public registration for this app.</p>
      </section>
    </main>
  );
}
