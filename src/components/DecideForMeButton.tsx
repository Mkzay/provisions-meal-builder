"use client";

import { ArrowRight, MagicWand } from "@/components/icons";
import { MealType } from "@/lib/types";
import { motion } from "framer-motion";
import React from "react";

interface DecideForMeButtonProps {
  mealType: MealType;
  hasReadyFood: boolean;
  onDecide: (mealType: MealType) => void;
}

/** The shortest path to a meal: one tap from the home screen. */
export const DecideForMeButton: React.FC<DecideForMeButtonProps> = ({ mealType, hasReadyFood, onDecide }) => {
  const meal = mealType === "Snack" ? "snack" : mealType.toLowerCase();
  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.985 }}
      onClick={() => {
        if (typeof window !== "undefined") window.navigator?.vibrate?.(14);
        onDecide(mealType);
      }}
      className="w-full min-h-[72px] mb-5 flex items-center gap-4 p-4 sm:p-5 rounded-3xl border-[2.5px] border-stone-900 dark:border-emerald-600/60 bg-emerald-300 dark:bg-emerald-950/70 text-left text-stone-900 dark:text-emerald-50 shadow-brutal dark:shadow-brutal-dark hover:shadow-brutal-hover active:translate-x-[2px] active:translate-y-[2px] active:shadow-none focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-stone-900 focus-visible:ring-offset-2 transition-all"
    >
      <span className="w-12 h-12 shrink-0 rounded-2xl bg-white dark:bg-stone-900 border-2 border-stone-900 dark:border-emerald-700 flex items-center justify-center">
        <MagicWand size={24} weight="duotone" className="text-emerald-800 dark:text-emerald-300" />
      </span>
      <span className="flex-1 min-w-0">
        <span className="block text-lg sm:text-xl font-display font-black tracking-tight">Decide {meal} for me</span>
        <span className="block text-sm font-medium text-stone-800 dark:text-emerald-100/80">
          {hasReadyFood ? "Starts with the food you already have ready." : "One tap to a plate from what's in your kitchen."}
        </span>
      </span>
      <ArrowRight size={22} weight="bold" className="shrink-0" />
    </motion.button>
  );
};
