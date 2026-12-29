export function googleSignInEnabled() {
  return process.env.NEXT_PUBLIC_ENABLE_GOOGLE_SIGN_IN?.trim().toLowerCase() !== "false";
}
