"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/browser";

type NativeOAuthCallbackClientProps = {
  app: string;
  code: string;
  intent: string;
  error: string;
};

export function NativeOAuthCallbackClient({ app, code, intent, error: callbackError }: NativeOAuthCallbackClientProps) {
  const router = useRouter();
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function finishSignIn() {
      if (callbackError) {
        setError("Google sign-in was cancelled or could not be completed. Please try again.");
        return;
      }
      if (!code || (app !== "customer" && app !== "vendor" && app !== "driver")) {
        setError("This Google sign-in link is invalid. Please try again.");
        return;
      }
      try {
        const supabase = supabaseBrowser();
        const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
        if (exchangeError) throw exchangeError;

        const response = await fetch("/api/auth/native-oauth/complete", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ app, intent }),
        });
        const result = await response.json() as { destination?: string; error?: string };
        if (!response.ok || !result.destination) {
          throw new Error(result.error ?? "Could not finish Google sign-in.");
        }
        if (!active) return;
        router.replace(result.destination);
        router.refresh();
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : "Could not finish Google sign-in.");
      }
    }
    void finishSignIn();
    return () => {
      active = false;
    };
  }, [app, callbackError, code, intent, router]);

  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <section className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-lg">
        {error
          ? <p role="alert" className="text-sm font-semibold text-red-700">{error}</p>
          : <p role="status" className="text-sm font-semibold text-slate-700">Finishing Google sign-in…</p>}
      </section>
    </main>
  );
}
