"use client";

import { useEffect, useRef } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";

type RealtimeTable = "orders" | "tickets" | "ticket_messages";

export function useRealtimeRefresh({
  channelName,
  table,
  onChange,
  filter,
  enabled = true,
}: {
  channelName: string;
  table: RealtimeTable;
  onChange: () => void;
  filter?: string;
  enabled?: boolean;
}) {
  const callback = useRef(onChange);

  useEffect(() => {
    callback.current = onChange;
  }, [onChange]);

  useEffect(() => {
    if (!enabled) return;
    const client = supabaseBrowser();
    let refreshTimer: number | undefined;
    const queueRefresh = () => {
      if (refreshTimer) window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => callback.current(), 150);
    };
    const channel = client.channel(`live:${channelName}`)
      .on("postgres_changes", {
        event: "*",
        schema: "public",
        table,
        ...(filter ? { filter } : {}),
      }, queueRefresh)
      .subscribe((status) => {
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          console.error(`Realtime subscription ${channelName} failed: ${status}`);
        }
      });
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") queueRefresh();
    };
    window.addEventListener("focus", refreshWhenVisible);
    document.addEventListener("visibilitychange", refreshWhenVisible);

    return () => {
      if (refreshTimer) window.clearTimeout(refreshTimer);
      window.removeEventListener("focus", refreshWhenVisible);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      void client.removeChannel(channel);
    };
  }, [channelName, enabled, filter, table]);
}
