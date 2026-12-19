"use client";

import { useSyncExternalStore } from "react";

/** The current time, refreshed every `stepMs`, for "5 min ago" and elapsed seconds. 0 on the server. */
export function useNow(stepMs = 30_000) {
  return useSyncExternalStore(
    (changed) => {
      const timer = setInterval(changed, stepMs);
      return () => clearInterval(timer);
    },
    () => Math.floor(Date.now() / stepMs) * stepMs,
    () => 0,
  );
}
