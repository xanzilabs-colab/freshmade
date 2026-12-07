"use client";

let pendingSession: Promise<void> | null = null;

export function ensureCustomerSession() {
  if (!pendingSession) {
    pendingSession = (async () => {
      const { supabaseBrowser } = await import("@/lib/supabase/browser");
      const supabase = supabaseBrowser();
      const { data, error } = await supabase.auth.getSession();
      if (error) throw error;
      if (!data.session) {
        const { error: signInError } = await supabase.auth.signInAnonymously();
        if (signInError) throw signInError;
      }
    })().finally(() => {
      pendingSession = null;
    });
  }
  return pendingSession;
}
