export function customerSessionErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  if (message.includes("staff account")) {
    return "You are signed in to a Fetcha staff account. Switch accounts to continue as a customer.";
  }
  if (message.includes("anonymous") && message.includes("disabled")) {
    return "Guest ordering is disabled in this Supabase project. Enable Anonymous Sign-Ins in Authentication settings, or sign in to continue.";
  }
  if (message.includes("could not verify the customer session")) {
    return "Your customer session could not be verified. Refresh the page or sign in again.";
  }
  if (message.includes("customer profile could not be verified")) {
    return "Your customer profile could not be verified. Sign in again to continue.";
  }
  if (message.includes("network") || message.includes("fetch") || message.includes("abort") || message.includes("timeout")) {
    return "Could not reach the customer session service. Check your connection and try again, or sign in.";
  }
  return "Could not start your customer session. Check your connection and try again, or sign in.";
}
