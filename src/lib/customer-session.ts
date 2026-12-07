"use client";

let pendingSession: Promise<void> | null = null;

export function ensureCustomerSession() {
  if (!pendingSession) {
    pendingSession = (async () => {
      const { supabaseBrowser } = await import("@/lib/supabase/browser");
      const supabase = supabaseBrowser();
      const { data, error } = await supabase.auth.getSession();
      if (error) throw error;
      if (data.session) {
        const response = await fetch("/api/customer/session", { cache: "no-store" });
        if (!response.ok) throw new Error("Could not verify the customer session.");
        const { role } = await response.json() as { role: string | null };
        if (role === "customer") return;
      }
      const { error: signInError } = await supabase.auth.signInAnonymously();
      if (signInError) throw signInError;
    })().finally(() => {
      pendingSession = null;
    });
  }
  return pendingSession;
}
