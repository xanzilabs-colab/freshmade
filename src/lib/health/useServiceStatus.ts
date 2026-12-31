"use client";

import { useCallback, useState } from "react";
import { usePolling } from "@/lib/polling/usePolling";

export function useServiceStatus(enabled = true) {
  const [status, setStatus] = useState<"ok" | "slow" | "degraded">("ok");

  const check = useCallback(async (signal: AbortSignal) => {
    const res = await fetch("/api/health", { signal, cache: "no-store" });
    const body = await res.json() as { status?: "ok" | "slow" | "degraded" };
    if (body.status === "slow" || body.status === "degraded") {
      setStatus(body.status);
    } else {
      setStatus("ok");
    }
  }, []);

  usePolling(check, 60_000, enabled);
  return status;
}
