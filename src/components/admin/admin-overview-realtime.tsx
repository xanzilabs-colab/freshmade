"use client";

import { useCallback } from "react";
import { useRouter } from "next/navigation";
import { useRealtimeRefresh } from "@/lib/realtime/use-realtime-refresh";

export function AdminOverviewRealtime() {
  const router = useRouter();
  const refresh = useCallback(() => router.refresh(), [router]);
  useRealtimeRefresh({ channelName: "admin-overview", table: "orders", onChange: refresh });
  return null;
}
