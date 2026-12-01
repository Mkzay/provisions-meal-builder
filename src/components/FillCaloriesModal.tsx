"use client";

import { FoodEnergyMatch } from "@/components/CaloriesField";
import { Check, MagnifyingGlass, X } from "@/components/icons";
import { ModalShell } from "@/components/ModalShell";
import { FOOD_BATCH_SIZE, matchStrength } from "@/lib/food-energy";
import { SupplyUpdates } from "@/lib/types";
import React, { useEffect, useMemo, useState } from "react";

export interface FillCaloriesItem {
  id: string;
  name: string;
  kind: "ingredient" | "ready_meal";
}

interface FillCaloriesModalProps {
  /** Items that have no calorie value yet. */
  items: FillCaloriesItem[];
  onClose: () => void;
  onSave: (id: string, kind: "ingredient" | "ready_meal", updates: SupplyUpdates) => Promise<void>;
}

type Row = {
  item: FillCaloriesItem;
  status: "waiting" | "done" | "failed";
  matches: FoodEnergyMatch[];
  /** Index into matches, or -1 to skip this item. */
  choice: number;
};

const SKIP = -1;

/**
 * Looks every item up in USDA FoodData Central, shows the closest match for each, and
 * saves only what the person keeps. Nothing is saved until they press Save.
 */
export const FillCaloriesModal: React.FC<FillCaloriesModalProps> = ({ items, onClose, onSave }) => {
  const [rows, setRows] = useState<Row[]>(() => items.map((item) => ({ item, status: "waiting", matches: [], choice: SKIP })));
  const [problem, setProblem] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    let active = true;
    const run = async () => {
      for (let i = 0; i < items.length; i += FOOD_BATCH_SIZE) {
        const batch = items.slice(i, i + FOOD_BATCH_SIZE);
        type BatchResult = Array<{ name: string; matches: FoodEnergyMatch[] }>;
        let results = null as BatchResult | null;
        try {
          const res = await fetch("/api/food-energy/batch", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ names: batch.map((b) => b.name) }),
          });
          const data = (await res.json().catch(() => null)) as { results?: BatchResult; error?: string } | null;
          if (res.ok && data?.results) results = data.results;
          else if (active) setProblem(data?.error || "The food database didn't answer. You can still add calories one item at a time.");
        } catch {
          if (active) setProblem("You seem to be offline. Try again when you're connected.");
        }
        if (!active) return;
        const ids = new Set(batch.map((b) => b.id));
        setRows((prev) =>
          prev.map((row) => {
            if (!ids.has(row.item.id)) return row;
            const found: FoodEnergyMatch[] = results ? results[batch.findIndex((b) => b.id === row.item.id)]?.matches ?? [] : [];
            // A weak best match (half the words or fewer) starts as Skip; the person can still pick it.
            const strong = found.length > 0 && matchStrength(row.item.name, found[0].description) > 0.5;
            return { ...row, status: results ? "done" : "failed", matches: found, choice: strong ? 0 : SKIP };
          })
        );
        if (!results) return; // Stop on the first failure: later batches would fail the same way.
      }
    };
    void run();
    return () => {
      active = false;
    };
  }, [items]);

  const chosen = useMemo(() => rows.filter((r) => r.choice !== SKIP && r.matches[r.choice]), [rows]);
  const waiting = rows.filter((r) => r.status === "waiting").length;

  const setChoice = (id: string, choice: number) =>
    setRows((prev) => prev.map((r) => (r.item.id === id ? { ...r, choice } : r)));

  const handleSave = async () => {
    if (chosen.length === 0 || isSaving) return;
    setIsSaving(true);
    for (const row of chosen) {
      const match = row.matches[row.choice];
      await onSave(row.item.id, row.item.kind, { kcalPer100g: match.kcalPer100g, kcalSource: match.source });
    }
    setIsSaving(false);
    onClose();
  };

  return (
    <ModalShell
      onClose={onClose}
      labelledBy="fill-calories-title"
      zClassName="z-[60]"
      panelClassName="relative w-full max-w-2xl max-h-[92dvh] sm:max-h-[88vh] flex flex-col bg-[#FAF8F5] dark:bg-[#141210] border-[2.5px] border-stone-900 dark:border-stone-700 rounded-t-[28px] sm:rounded-3xl shadow-brutal-lg dark:shadow-brutal-dark overflow-hidden"
    >
      <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3 sm:py-4 border-b-2 border-stone-900 dark:border-stone-700 shrink-0">
        <div className="min-w-0">
          <h3 id="fill-calories-title" className="text-base sm:text-lg font-display font-black text-stone-900 dark:text-stone-100">
            Fill in calories
          </h3>
          <p className="text-xs font-medium text-stone-600 dark:text-stone-400">
            Closest match from USDA FoodData Central for each item, per 100 g. Change or skip any before saving.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="inline-flex items-center justify-center min-h-11 min-w-11 rounded-xl border-2 border-stone-900 dark:border-stone-700 bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 shadow-brutal-xs shrink-0"
        >
          <X size={18} weight="bold" />
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto modal-scroll-contain p-3 sm:p-5 space-y-2">
        <p aria-live="polite" className="text-xs font-bold text-stone-700 dark:text-stone-300 px-1">
          {waiting > 0 && !problem
            ? `Looking up ${waiting} of ${rows.length} items…`
            : problem ?? `${chosen.length} of ${rows.length} items will get calories.`}
        </p>

        {rows.map((row) => {
          const labelId = `fill-${row.item.id}`;
          return (
            <div
              key={row.item.id}
              className={`p-3 rounded-2xl border-2 border-stone-900 dark:border-stone-700 ${
                row.choice === SKIP ? "bg-stone-100 dark:bg-stone-900/60" : "bg-white dark:bg-stone-800"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span id={labelId} className="text-sm font-black text-stone-900 dark:text-stone-100 break-words min-w-0">
                  {row.item.name}
                </span>
                {row.status === "waiting" ? (
                  <span className="inline-flex items-center gap-1 text-xs font-bold text-stone-500 dark:text-stone-400 shrink-0">
                    <MagnifyingGlass size={12} weight="bold" aria-hidden /> Looking…
                  </span>
                ) : row.choice !== SKIP ? (
                  <span className="inline-flex items-center gap-1 text-xs font-black text-emerald-800 dark:text-emerald-300 shrink-0">
                    <Check size={12} weight="bold" aria-hidden /> {Math.round(row.matches[row.choice].kcalPer100g)} kcal/100 g
                  </span>
                ) : (
                  <span className="text-xs font-bold text-stone-500 dark:text-stone-400 shrink-0">Skipped</span>
                )}
              </div>

              {row.status === "done" && row.matches.length === 0 && (
                <p className="mt-1 text-xs font-medium text-stone-600 dark:text-stone-400">
                  No match found. You can type it in from the item&apos;s edit button.
                </p>
              )}
              {row.matches.length > 0 && (
                <select
                  aria-labelledby={labelId}
                  value={row.choice}
                  onChange={(e) => setChoice(row.item.id, Number(e.target.value))}
                  className="mt-2 min-h-11 w-full rounded-xl border-2 border-stone-900 dark:border-stone-700 bg-stone-50 dark:bg-stone-900 px-2 text-sm font-semibold text-stone-900 dark:text-stone-100"
                >
                  {row.matches.map((m, i) => (
                    <option key={m.fdcId} value={i}>
                      {m.description} · {Math.round(m.kcalPer100g)} kcal
                    </option>
                  ))}
                  <option value={SKIP}>Skip this item</option>
                </select>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex items-center justify-end gap-2 px-4 sm:px-6 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t-2 border-stone-900 dark:border-stone-700 shrink-0">
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center justify-center min-h-11 px-4 rounded-xl border-2 border-stone-900 dark:border-stone-700 bg-stone-100 dark:bg-stone-800 text-xs font-black text-stone-700 dark:text-stone-300"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={handleSave}
          disabled={chosen.length === 0 || isSaving}
          className="inline-flex items-center justify-center min-h-11 px-5 rounded-xl border-2 border-stone-900 bg-emerald-300 dark:bg-emerald-400 text-xs font-black text-stone-900 dark:text-stone-950 shadow-brutal-xs disabled:opacity-50"
        >
          {isSaving ? "Saving…" : `Save ${chosen.length} ${chosen.length === 1 ? "item" : "items"}`}
        </button>
      </div>
    </ModalShell>
  );
};
