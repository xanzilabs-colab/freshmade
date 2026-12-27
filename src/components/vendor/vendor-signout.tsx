"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { clearClientReadCache } from "@/lib/client-read-cache";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { deleteFirebaseWebPushTokenOnSignOut } from "@/lib/firebase-web-push-client";

export function VendorSignOut() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function signOut() {
    setBusy(true);
    setError("");
    try {
      await deleteFirebaseWebPushTokenOnSignOut();
      const { error: signOutError } = await supabaseBrowser().auth.signOut();
      if (signOutError) throw signOutError;
      clearClientReadCache();
      router.replace("/vendor/login");
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not sign out.");
      setBusy(false);
    }
  }

  return <section className="vendor-account-session" aria-labelledby="vendor-account-session-heading">
    <h2 id="vendor-account-session-heading">Account</h2>
    <p>Sign out of your vendor account on this device.</p>
    {error && <p className="fm-snackbar fm-snackbar--error" role="alert">{error}</p>}
    <button className="vendor-signout" type="button" aria-busy={busy} disabled={busy} onClick={() => void signOut()}>
      {busy ? "Signing out…" : "Sign out"}
    </button>
  </section>;
}
