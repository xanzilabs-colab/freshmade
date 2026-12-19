"use client";

import { useEffect, useRef } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";

type RealtimeTable = "marketplace_promotion_banners" | "ad_campaigns" | "orders" | "parcel_deliveries" | "tickets" | "ticket_messages" | "vendors" | "products" | "product_images" | "shop_lists" | "shop_runs" | "shop_list_items";

export function useRealtimeRefresh({
  channelName,
  table,
  onChange,
  filter,
  enabled = true,
  pollIntervalMs = 0,
}: {
  channelName: string;
  table: RealtimeTable | readonly RealtimeTable[];
  onChange: () => void;
  filter?: string | Partial<Record<RealtimeTable, string>>;
  enabled?: boolean;
  pollIntervalMs?: number;
}) {
  const callback = useRef(onChange);

  useEffect(() => {
    callback.current = onChange;
  }, [onChange]);

  useEffect(() => {
    if (!enabled) return;
    const client = supabaseBrowser();
    let refreshTimer: number | undefined;
    let refreshInProgress = false;
    const refresh = () => {
      if (refreshInProgress) return;
      refreshInProgress = true;
      void Promise.resolve()
        .then(() => callback.current())
        .catch((error: unknown) => console.error(`Realtime refresh ${channelName} failed.`, error))
        .finally(() => { refreshInProgress = false; });
    };
    const queueRefresh = () => {
      if (refreshTimer) window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(refresh, 150);
    };
    let channel = client.channel(`live:${channelName}`);
    const subscribedTables: readonly RealtimeTable[] = typeof table === "string" ? [table] : table;
    for (const subscribedTable of subscribedTables) {
      const tableFilter = typeof filter === "string" ? filter : filter?.[subscribedTable];
      channel = channel.on("postgres_changes", {
        event: "*",
        schema: "public",
        table: subscribedTable,
        ...(tableFilter ? { filter: tableFilter } : {}),
      }, queueRefresh);
    }
    channel = channel.subscribe((status) => {
      if (status === "SUBSCRIBED") queueRefresh();
      if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        console.error(`Realtime subscription ${channelName} failed: ${status}`);
      }
    });
    const pollTimer = pollIntervalMs > 0
      ? window.setInterval(() => {
        if (document.visibilityState === "visible") queueRefresh();
      }, pollIntervalMs)
      : undefined;
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") queueRefresh();
    };
    window.addEventListener("focus", refreshWhenVisible);
    document.addEventListener("visibilitychange", refreshWhenVisible);

    return () => {
      if (refreshTimer) window.clearTimeout(refreshTimer);
      if (pollTimer) window.clearInterval(pollTimer);
      window.removeEventListener("focus", refreshWhenVisible);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      void client.removeChannel(channel);
    };
  }, [channelName, enabled, filter, pollIntervalMs, table]);
}
