"use client";

import { ArrowClockwise, CloudArrowUp, CloudSlash } from "@/components/icons";
import React, { useState } from "react";

interface SyncStatusBadgeProps {
  isOnline: boolean;
  pendingChanges: number;
  /** The latest kitchen couldn't be loaded, so the screen shows the copy saved on this device. */
  showingDeviceCopy: boolean;
  onSyncNow: () => Promise<void>;
}

function waitingText(count: number): string {
  return count === 1 ? "1 change waiting to send" : `${count} changes waiting to send`;
}

/**
 * Says when the screen isn't the latest: offline, an offline copy, or changes waiting
 * on this device. Shows nothing when everything is in sync.
 */
export const SyncStatusBadge: React.FC<SyncStatusBadgeProps> = ({ isOnline, pendingChanges, showingDeviceCopy, onSyncNow }) => {
  const [isSyncing, setIsSyncing] = useState(false);

  let title: string | null = null;
  let detail: string | null = null;
  if (!isOnline) {
    title = "You're offline";
    detail = pendingChanges > 0
      ? `Showing the copy on this device. ${waitingText(pendingChanges)}.`
      : "Showing the copy on this device. Changes you make will send when you're back online.";
  } else if (showingDeviceCopy) {
    title = "Offline copy";
    detail = pendingChanges > 0
      ? `We couldn't load your latest kitchen. ${waitingText(pendingChanges)}.`
      : "We couldn't load your latest kitchen, so this is the copy on this device.";
  } else if (pendingChanges > 0) {
    title = "Not synced yet";
    detail = `${waitingText(pendingChanges)}.`;
  }

  const handleSync = async () => {
    setIsSyncing(true);
    try {
      await onSyncNow();
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <div role="status" aria-live="polite" className="empty:hidden">
      {title && (
        <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border-2 border-stone-900 dark:border-stone-700 bg-amber-100 dark:bg-amber-950/40 px-3 py-2 shadow-brutal-xs dark:shadow-brutal-dark-xs">
          <span className="inline-flex items-center gap-2 text-sm font-black text-stone-900 dark:text-amber-200">
            {isOnline ? <CloudArrowUp size={18} weight="bold" aria-hidden /> : <CloudSlash size={18} weight="bold" aria-hidden />}
            {title}
          </span>
          <span className="basis-full sm:basis-auto sm:flex-1 sm:min-w-[12rem] text-xs font-semibold text-stone-700 dark:text-stone-300">{detail}</span>
          {isOnline && (
            <button
              type="button"
              onClick={handleSync}
              disabled={isSyncing}
              className="inline-flex items-center justify-center gap-1.5 min-h-11 px-3 rounded-xl border-2 border-stone-900 dark:border-stone-600 bg-white dark:bg-stone-800 text-xs font-black text-stone-900 dark:text-stone-100 shadow-brutal-xs dark:shadow-brutal-dark-xs hover:bg-stone-100 dark:hover:bg-stone-700 disabled:opacity-60"
            >
              <ArrowClockwise size={14} weight="bold" aria-hidden className={isSyncing ? "animate-spin" : undefined} />
              {isSyncing ? "Syncing…" : "Sync now"}
            </button>
          )}
        </div>
      )}
    </div>
  );
};
