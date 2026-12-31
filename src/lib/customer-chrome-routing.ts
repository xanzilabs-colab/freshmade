const customerChromeExcludedPrefixes = ["/vendor", "/driver", "/admin", "/api", "/auth"];
const authenticationRoutePrefixes = [
  "/auth",
  "/account/sign-in",
  "/account/sign-up",
  "/vendor/login",
  "/vendor/google-signup",
  "/driver/login",
  "/driver/apply",
  "/admin/login",
];

export function shouldRenderCustomerChrome(path: string) {
  return path !== "/" && !customerChromeExcludedPrefixes.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}

export function isAuthenticationRoute(path: string) {
  return authenticationRoutePrefixes.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}

export function shouldShowCustomerServiceStatus(path: string) {
  return shouldRenderCustomerChrome(path)
    && !isAuthenticationRoute(path);
}
