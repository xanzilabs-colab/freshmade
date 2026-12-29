"use client";

import { useEffect, useState } from "react";
import { useServiceStatus } from "@/lib/health/useServiceStatus";

export function ServiceStatusBanner() {
  const status = useServiceStatus();
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    setDismissed(sessionStorage.getItem("fetcha-service-status-dismissed") === "1");
  }, []);

  if (status === "ok" || dismissed) return null;
  const message = status === "slow"
    ? "Things are running a little slower than usual. Your orders and payments are safe."
    : "We're having trouble loading some pages right now. You can still browse saved items. Please try again shortly.";

  return (
    <div role="status" className="fixed inset-x-0 top-0 z-[100] bg-white px-4 py-3 text-center text-sm shadow">
      <span>{message}</span>
      <button
        type="button"
        className="ml-3 underline"
        onClick={() => {
          sessionStorage.setItem("fetcha-service-status-dismissed", "1");
          setDismissed(true);
        }}
      >
        Dismiss
      </button>
    </div>
  );
}
