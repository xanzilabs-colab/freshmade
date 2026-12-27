"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";

type NativeOAuthCallbackClientProps = {
  app: string;
  code: string;
  intent: string;
  error: string;
};

function isOAuthApp(value: string): value is "customer" | "vendor" | "driver" {
  return value === "customer" || value === "vendor" || value === "driver";
}

export function NativeOAuthCallbackClient({ app, code, intent, error: callbackError }: NativeOAuthCallbackClientProps) {
  const [error, setError] = useState("");
  const retryPath = app === "vendor"
    ? "/vendor/login?oauth=retry"
    : app === "driver"
      ? "/driver/login?oauth=retry"
      : "/account/sign-in?oauth=retry";

  useEffect(() => {
    let active = true;
    async function finishSignIn() {
      if (callbackError) {
        setError("Sign-in was cancelled or could not be completed. Please try again.");
        return;
      }
      if (!code || (app && !isOAuthApp(app))) {
        setError("This sign-in link is invalid. Please try again.");
        return;
      }
      try {
        const supabase = supabaseBrowser();
        const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
        if (exchangeError) throw exchangeError;

        const response = await fetch("/api/auth/native-oauth/complete", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...(app ? { app } : {}),
            intent: intent === "link" ? "link" : "sign_in",
          }),
        });
        const result = await response.json() as { destination?: string; error?: string };
        if (!response.ok || !result.destination) {
          throw new Error(result.error ?? "Could not finish sign-in.");
        }
        if (!active) return;
        window.location.replace(result.destination);
      } catch (reason) {
        if (!active) return;
        const code = typeof reason === "object" && reason !== null && "code" in reason
          ? reason.code
          : undefined;
        setError(code === "pkce_code_verifier_not_found" || code === "flow_state_expired"
          ? "This sign-in link expired or opened in another browser. Start Google sign-in again in this app."
          : reason instanceof Error ? reason.message : "Could not finish Google sign-in.");
      }
    }
    void finishSignIn();
    return () => {
      active = false;
    };
  }, [app, callbackError, code, intent]);

  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <section className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-lg">
        {error
          ? <>
            <p role="alert" className="text-sm font-semibold text-red-700">{error}</p>
            <Link href={retryPath} className="mt-4 inline-flex min-h-11 items-center justify-center rounded-xl bg-teal-800 px-4 text-sm font-bold text-white">
              Start sign-in again
            </Link>
          </>
          : <p role="status" className="text-sm font-semibold text-slate-700">Finishing Google sign-in…</p>}
      </section>
    </main>
  );
}
