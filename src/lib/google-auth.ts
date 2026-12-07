import "server-only";

import { HttpError } from "./errors";
import { supabaseServer } from "./supabase/server";

export async function requireGoogleAccount() {
  const supabase = await supabaseServer();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) throw new HttpError(401, "Sign in with Google before continuing.");

  const providers = user.app_metadata?.providers;
  const hasGoogleIdentity = (Array.isArray(providers) && providers.includes("google"))
    || user.identities?.some((identity) => identity.provider === "google");
  if (!hasGoogleIdentity || !user.email_confirmed_at) {
    throw new HttpError(403, "Use a verified Google account to continue.");
  }
  return user;
}
