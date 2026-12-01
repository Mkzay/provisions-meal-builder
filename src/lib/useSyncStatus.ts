"use client";

import { useSyncExternalStore } from "react";
import { countPendingChanges, OUTBOX_CHANGE_EVENT } from "./offline-storage";

function subscribe(onChange: () => void): () => void {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  window.addEventListener(OUTBOX_CHANGE_EVENT, onChange);
  // Another tab can send or queue changes too.
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
    window.removeEventListener(OUTBOX_CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** Whether the browser thinks it is online, and how many changes wait on this device. */
export function useSyncStatus(): { isOnline: boolean; pendingChanges: number } {
  const isOnline = useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
  const pendingChanges = useSyncExternalStore(subscribe, countPendingChanges, () => 0);
  return { isOnline, pendingChanges };
}
