export function customerSessionErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  if (message.includes("staff account")) {
    return "You are signed in to a FreshMade staff account. Switch accounts to continue as a customer.";
  }
  if (message.includes("anonymous") && message.includes("disabled")) {
    return "Guest ordering is disabled in this Supabase project. Enable Anonymous Sign-Ins in Authentication settings, or sign in to continue.";
  }
  return "Could not start your customer session. Check your connection and try again, or sign in.";
}
