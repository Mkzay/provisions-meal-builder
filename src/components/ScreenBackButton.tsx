import { ArrowLeft } from "@/components/icons";
import React from "react";

/**
 * "Back" at the top left of a full-screen page on phones and tablets (ModalShell
 * variant="screen"). Hidden from 1024px up, where the same dialog shows its close button.
 */
export const ScreenBackButton: React.FC<{ onClick: () => void }> = ({ onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className="lg:hidden inline-flex items-center gap-1 min-h-11 -ml-1 pr-2 text-sm font-black text-stone-900 dark:text-stone-100 active:opacity-60 shrink-0"
  >
    <ArrowLeft size={20} weight="bold" aria-hidden />
    Back
  </button>
);
