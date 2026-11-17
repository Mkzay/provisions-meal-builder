"use client";

import { dismissToast, flushToasts, getToasts, runToastAction, subscribeToasts, Toast } from "@/lib/toast";
import React, { useEffect, useSyncExternalStore } from "react";

const EMPTY: Toast[] = [];

const TONE_STYLES: Record<Toast["tone"], string> = {
  info: "bg-stone-900 text-white border-stone-900 dark:bg-stone-100 dark:text-stone-900 dark:border-stone-100",
  success: "bg-emerald-300 text-stone-900 border-stone-900",
  error: "bg-rose-200 text-stone-900 border-stone-900",
};

const TONE_PREFIX: Record<Toast["tone"], string> = {
  info: "",
  success: "Done: ",
  error: "Problem: ",
};

export const Toaster: React.FC = () => {
  const toasts = useSyncExternalStore(subscribeToasts, getToasts, () => EMPTY);

  // If the page is closed while an Undo is still on screen, finish that work now.
  useEffect(() => {
    window.addEventListener("pagehide", flushToasts);
    return () => window.removeEventListener("pagehide", flushToasts);
  }, []);

  return (
    <div
      data-toast-region
      aria-live="polite"
      aria-relevant="additions"
      className="fixed inset-x-3 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] sm:inset-x-auto sm:right-6 sm:bottom-6 z-[70] flex flex-col gap-2 sm:w-96 pointer-events-none"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role={toast.tone === "error" ? "alert" : "status"}
          className={`pointer-events-auto flex items-center gap-3 pl-4 pr-2 py-2 rounded-2xl border-2 shadow-brutal-sm dark:shadow-brutal-dark-sm ${TONE_STYLES[toast.tone]}`}
        >
          <p className="flex-1 text-sm font-bold leading-snug py-1.5">
            <span className="sr-only">{TONE_PREFIX[toast.tone]}</span>
            {toast.message}
          </p>
          {toast.actionLabel && (
            <button
              type="button"
              onClick={() => runToastAction(toast.id)}
              className="inline-flex items-center justify-center min-h-[44px] px-4 rounded-xl border-2 border-stone-900 bg-amber-300 text-stone-900 text-sm font-bold hover:bg-amber-200 active:translate-x-[1px] active:translate-y-[1px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-stone-900 transition-all shrink-0"
            >
              {toast.actionLabel}
            </button>
          )}
          <button
            type="button"
            onClick={() => dismissToast(toast.id)}
            aria-label="Dismiss message"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-base font-bold opacity-80 hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current shrink-0"
          >
            ✕
          </button>
        </div>
      ))}
    </div>
  );
};
