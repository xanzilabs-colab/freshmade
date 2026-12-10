"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

export function RouteLoadingIndicator() {
  const pathname = usePathname();
  const [navigationLoading, setNavigationLoading] = useState(false);
  const [requestLoading, setRequestLoading] = useState(false);

  useEffect(() => {
    setNavigationLoading(false);
  }, [pathname]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
    const originalFetch = window.fetch;
    let activeRequests = 0;
    let requestTimer: ReturnType<typeof setTimeout> | null = null;
    const showSoon = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setNavigationLoading(true), 120);
      if (fallbackTimer) clearTimeout(fallbackTimer);
      fallbackTimer = setTimeout(() => setNavigationLoading(false), 12000);
    };
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (!(event.target instanceof Element)) return;
      const anchor = event.target.closest("a[href]");
      if (!(anchor instanceof HTMLAnchorElement) || anchor.target === "_blank" || anchor.hasAttribute("download")) return;
      const destination = new URL(anchor.href, window.location.href);
      if (destination.origin !== window.location.origin) return;
      if (destination.pathname === window.location.pathname) return;
      showSoon();
    };
    const onPopState = () => showSoon();
    const trackedFetch: typeof window.fetch = async (input, init) => {
      const requestUrl = input instanceof Request ? input.url : String(input);
      let isSameOrigin = false;
      try {
        isSameOrigin = new URL(requestUrl, window.location.href).origin === window.location.origin;
      } catch {
        return originalFetch.call(window, input, init);
      }
      if (!isSameOrigin) return originalFetch.call(window, input, init);
      activeRequests += 1;
      if (activeRequests === 1) {
        requestTimer = setTimeout(() => setRequestLoading(true), 180);
      }
      try {
        return await originalFetch.call(window, input, init);
      } finally {
        activeRequests = Math.max(0, activeRequests - 1);
        if (activeRequests === 0) {
          if (requestTimer) clearTimeout(requestTimer);
          requestTimer = null;
          setRequestLoading(false);
        }
      }
    };
    window.fetch = trackedFetch;
    document.addEventListener("click", onClick, true);
    window.addEventListener("popstate", onPopState);
    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("popstate", onPopState);
      if (window.fetch === trackedFetch) window.fetch = originalFetch;
      if (timer) clearTimeout(timer);
      if (fallbackTimer) clearTimeout(fallbackTimer);
      if (requestTimer) clearTimeout(requestTimer);
    };
  }, []);

  return navigationLoading || requestLoading ? <div className="app-route-progress" role="status" aria-live="polite">
    <span className="fm-loading-spinner" aria-hidden="true" />
    <span>Loading page…</span>
  </div> : null;
}
