"use client";

import { Bell } from "@/components/icons";
import { ThemeToggle } from "@/components/ThemeToggle";
import { MealType } from "@/lib/types";
import React from "react";

interface MobileHeaderProps {
  owner: string;
  mealType: MealType;
  onOpenNotification: () => void;
  onOpenWalkthrough?: () => void;
}

export const MobileHeader: React.FC<MobileHeaderProps> = ({
  owner,
  mealType,
  onOpenNotification,
  onOpenWalkthrough,
}) => {
  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return "Good morning";
    if (hour < 17) return "Good afternoon";
    return "Good evening";
  };

  const getMealEmoji = (type: MealType) => {
    switch (type) {
      case "Breakfast":
        return "🍳";
      case "Lunch":
        return "🍲";
      case "Dinner":
        return "🍛";
      case "Snack":
        return "🥪";
      default:
        return "🍽️";
    }
  };

  return (
    <header className="sm:hidden shrink-0 relative z-30 bg-stone-50/95 dark:bg-[#141210]/95 backdrop-blur-md border-b-2 border-stone-900 dark:border-stone-800 px-4 sm:px-6 pt-[max(0.875rem,env(safe-area-inset-top,14px))] pb-3.5 flex items-center justify-between shadow-[0_2px_8px_rgba(0,0,0,0.03)]">
      {/* Left: meal time, then the greeting as the title. Takes all the room the buttons leave. */}
      <div className="flex flex-col min-w-0 flex-1 pr-3">
        <span className="text-xs font-bold text-stone-600 dark:text-stone-400 leading-tight">
          <span aria-hidden="true">{getMealEmoji(mealType)} </span>
          {mealType} time
        </span>
        <span className="font-display font-black text-base text-stone-900 dark:text-stone-100 leading-tight truncate">
          {getGreeting()}, {owner}
        </span>
      </div>

      {/* Right: theme, tour and notifications. Profile is the Hub tab in the bottom bar. */}
      <div className="flex items-center gap-2 shrink-0">
        <ThemeToggle />
        {onOpenWalkthrough && (
          <button
            type="button"
            onClick={onOpenWalkthrough}
            className="min-h-11 min-w-11 rounded-xl border-2 border-stone-900 dark:border-stone-700 bg-purple-200 dark:bg-purple-950/60 hover:bg-purple-300 dark:hover:bg-purple-900/60 text-stone-900 dark:text-purple-200 font-display font-black text-xs shadow-brutal-xs flex items-center justify-center active:translate-x-0.5 active:translate-y-0.5 transition-transform shrink-0"
            title="How Provisions Works"
            aria-label="How Provisions Works"
          >
            ?
          </button>
        )}
        <button
          type="button"
          onClick={onOpenNotification}
          className="inline-flex items-center justify-center min-h-11 min-w-11 p-2 rounded-xl border-2 border-stone-900 dark:border-stone-700 bg-white dark:bg-stone-900 hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-900 dark:text-stone-100 shadow-brutal-xs active:translate-x-0.5 active:translate-y-0.5 transition-transform"
          aria-label="Notifications"
        >
          <Bell size={16} weight="bold" />
        </button>
      </div>
    </header>
  );
};
