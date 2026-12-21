"use client";

import { useEffect } from "react";

export function usePolling(
  fn: (signal: AbortSignal) => Promise<void>,
  intervalMs: number,
  enabled = true,
  immediate = true,
) {
  useEffect(() => {
    if (!enabled) return;

    let timer: ReturnType<typeof setTimeout> | undefined;
    let activeRequest: AbortController | null = null;
    let running = false;
    let resumeAfterRequest = false;
    const clearTimer = () => {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
    };
    const schedule = () => {
      if (document.visibilityState !== "visible" || timer !== undefined) return;
      timer = setTimeout(() => {
        timer = undefined;
        void tick();
      }, intervalMs);
    };
    const tick = async () => {
      if (running || document.visibilityState !== "visible") return;
      running = true;
      const request = new AbortController();
      activeRequest = request;
      try {
        await fn(request.signal);
      } catch (error) {
        if (!request.signal.aborted) console.error("Polling request failed.", error);
      } finally {
        running = false;
        if (activeRequest === request) activeRequest = null;
        if (resumeAfterRequest) {
          resumeAfterRequest = false;
          void tick();
        } else if (!request.signal.aborted) {
          schedule();
        }
      }
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        clearTimer();
        activeRequest?.abort();
      } else {
        clearTimer();
        if (running) resumeAfterRequest = true;
        else void tick();
      }
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    if (immediate) void tick();
    else schedule();

    return () => {
      clearTimer();
      activeRequest?.abort();
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [enabled, fn, immediate, intervalMs]);
}
