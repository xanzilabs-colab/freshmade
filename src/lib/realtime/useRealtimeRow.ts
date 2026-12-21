"use client";

import { useEffect } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabaseBrowser } from "@/lib/supabase/browser";

type RealtimeEvent = "INSERT" | "UPDATE" | "DELETE" | "*";
type Listener = (payload: unknown) => void;
type SharedSubscription = {
  channel: RealtimeChannel;
  client: ReturnType<typeof supabaseBrowser>;
  listeners: Set<Listener>;
};

const subscriptions = new Map<string, SharedSubscription>();

export function useRealtimeRow({
  table,
  filter,
  event = "*",
  onChange,
  enabled = true,
}: {
  table: string;
  filter?: string;
  event?: RealtimeEvent;
  onChange: (payload: unknown) => void;
  enabled?: boolean;
}) {
  useEffect(() => {
    if (!enabled) return;
    const client = supabaseBrowser();
    const key = JSON.stringify([table, filter ?? null, event]);
    const listener: Listener = (payload) => onChange(payload);
    let shared = subscriptions.get(key);

    if (shared) {
      shared.listeners.add(listener);
    } else {
      const listeners = new Set([listener]);
      let channel = client.channel(`rt:${table}:${filter ? encodeURIComponent(filter) : "all"}`);
      channel = channel.on("postgres_changes", {
        event,
        schema: "public",
        table,
        ...(filter ? { filter } : {}),
      }, (payload) => {
        for (const activeListener of [...listeners]) {
          try {
            activeListener(payload);
          } catch (error) {
            console.error(`Realtime listener for ${table} failed.`, error);
          }
        }
      });
      shared = { channel, client, listeners };
      subscriptions.set(key, shared);
      channel.subscribe();
    }

    return () => {
      const current = subscriptions.get(key);
      if (!current) return;
      current.listeners.delete(listener);
      if (current.listeners.size === 0) {
        subscriptions.delete(key);
        void current.client.removeChannel(current.channel);
      }
    };
  }, [enabled, event, filter, onChange, table]);
}
