"use client";

import { useCallback } from "react";
import { useRouter } from "next/navigation";
import { usePolling } from "@/lib/polling/usePolling";

export function AdminOverviewRealtime() {
  const router = useRouter();
  const refresh = useCallback(async (_signal: AbortSignal) => router.refresh(), [router]);
  usePolling(refresh, 30_000, true, false);
  return null;
}
