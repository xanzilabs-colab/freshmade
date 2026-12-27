const customerChromeExcludedPrefixes = ["/vendor", "/driver", "/admin", "/api", "/auth"];

export function shouldRenderCustomerChrome(path: string) {
  return path !== "/" && !customerChromeExcludedPrefixes.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}
