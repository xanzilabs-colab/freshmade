"use client";

let pendingSession: Promise<void> | null = null;
const CUSTOMER_SESSION_REQUEST_TIMEOUT_MS = 15_000;

async function fetchCustomerSession() {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), CUSTOMER_SESSION_REQUEST_TIMEOUT_MS);
  try {
    return await fetch("/api/customer/session", { cache: "no-store", signal: controller.signal });
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export async function requireSavedCustomerSession() {
  const { supabaseBrowser } = await import("@/lib/supabase/browser");
  const { data, error } = await supabaseBrowser().auth.getSession();
  if (error) throw error;
  const user = data.session?.user;
  if (!user || user.is_anonymous) {
    throw new Error("Sign in to the account that owns this order, then open it again.");
  }

  const response = await fetch("/api/customer/session", { cache: "no-store" });
  if (!response.ok) throw new Error("Could not verify the signed-in customer session.");
  const result = await response.json() as { role: string | null; userId?: string; isAnonymous?: boolean };
  if (result.role !== "customer" || result.userId !== user.id || result.isAnonymous) {
    throw new Error("Your customer session changed. Sign in again to view your orders.");
  }
  return user.id;
}

export function ensureCustomerSession() {
  if (!pendingSession) {
    pendingSession = (async () => {
      const { supabaseBrowser } = await import("@/lib/supabase/browser");
      const supabase = supabaseBrowser();
      const { data, error } = await supabase.auth.getSession();
      if (error) throw error;
      if (data.session) {
        let response = await fetchCustomerSession();
        if (response.status === 401) {
          const { data: refreshed, error: refreshError } = await supabase.auth.refreshSession();
          if (refreshError) throw refreshError;
          if (refreshed.session) response = await fetchCustomerSession();
          if (response.status === 401) {
            const { error: signOutError } = await supabase.auth.signOut();
            if (signOutError) throw signOutError;
          }
        }
        if (response.status !== 401) {
          if (!response.ok) throw new Error("Could not verify the customer session.");
          const { role } = await response.json() as { role: string | null };
          if (role === "customer") return;
          if (role) throw new Error("You are signed in to a staff account. Switch accounts before using customer checkout.");
          throw new Error("Your customer profile could not be verified. Sign in again to continue.");
        }
      }
      const { error: signInError } = await supabase.auth.signInAnonymously();
      if (signInError) throw signInError;
    })().finally(() => {
      pendingSession = null;
    });
  }
  return pendingSession;
}
