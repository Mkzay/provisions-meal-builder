"use client";

import { MagnifyingGlass, X } from "@/components/icons";
import React, { useId, useState } from "react";

export interface FoodEnergyMatch {
  fdcId: number;
  description: string;
  kcalPer100g: number;
  source: string;
}

export interface CaloriesValue {
  /** Text in the box, so a half-typed number is kept as typed. Empty means not set. */
  text: string;
  source?: string;
}

interface CaloriesFieldProps {
  value: CaloriesValue;
  onChange: (value: CaloriesValue) => void;
  /** What to search for when the person taps "Look up" (usually the item name). */
  searchText: string;
  /** Put the cursor in the number box when the dialog opens (opened from "Add kcal"). */
  autoFocus?: boolean;
}

const MAX_KCAL = 950;

/** The number in the box, or null when empty. undefined when it isn't a usable number. */
export function parseCaloriesText(text: string): number | null | undefined {
  const trimmed = text.trim().replace(",", ".");
  if (!trimmed) return null;
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value < 0 || value > MAX_KCAL) return undefined;
  return Math.round(value * 10) / 10;
}

/**
 * Calories per 100 g for one kitchen item. The person can type a number, or look the
 * item up in USDA FoodData Central and pick the closest match.
 */
export const CaloriesField: React.FC<CaloriesFieldProps> = ({ value, onChange, searchText, autoFocus = false }) => {
  const inputId = useId();
  const hintId = useId();
  const [matches, setMatches] = useState<FoodEnergyMatch[] | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [lookupMessage, setLookupMessage] = useState<string | null>(null);

  const parsed = parseCaloriesText(value.text);
  const isInvalid = parsed === undefined;
  const query = searchText.trim();

  const lookUp = async () => {
    if (query.length < 2 || isSearching) return;
    setIsSearching(true);
    setLookupMessage(null);
    try {
      const res = await fetch(`/api/food-energy?q=${encodeURIComponent(query)}`, { cache: "no-store" });
      const data = (await res.json().catch(() => null)) as { matches?: FoodEnergyMatch[]; error?: string } | null;
      if (res.ok) {
        const found = data?.matches ?? [];
        setMatches(found);
        if (found.length === 0) setLookupMessage(`Nothing found for "${query}". Try a simpler name, or type the number in.`);
      } else {
        setMatches(null);
        // 400, 429 and 503 carry a message written for people (too short, too many, not set up, database down).
        setLookupMessage(
          res.status === 401 || res.status === 403
            ? "You've been signed out. Sign in again to look up calories, or type the number in."
            : [400, 429, 503].includes(res.status) && data?.error
              ? data.error
              : "Calorie lookup didn't work. You can type the number in."
        );
      }
    } catch {
      setMatches(null);
      setLookupMessage("You seem to be offline. You can still type the number in.");
    } finally {
      setIsSearching(false);
    }
  };

  return (
    <div>
      <label htmlFor={inputId} className="block text-xs font-black uppercase tracking-wider text-stone-700 dark:text-stone-300 mb-1">
        Calories per 100 g <span className="normal-case font-semibold text-stone-500 dark:text-stone-400">(optional)</span>
      </label>
      <div className="flex gap-2">
        <div className="relative flex-1 min-w-0">
          <input
            id={inputId}
            autoFocus={autoFocus}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={value.text}
            onChange={(e) => onChange({ text: e.target.value, source: undefined })}
            placeholder="e.g. 130"
            aria-invalid={isInvalid || undefined}
            aria-describedby={hintId}
            className={`min-h-11 w-full pl-3 pr-14 py-2 text-sm font-semibold rounded-xl border-2 bg-stone-50 dark:bg-stone-800 text-stone-900 dark:text-stone-100 focus:outline-none shadow-brutal-xs ${
              isInvalid ? "border-rose-600 dark:border-rose-500" : "border-stone-900 dark:border-stone-700"
            }`}
          />
          <span aria-hidden className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-stone-500 dark:text-stone-400">
            kcal
          </span>
        </div>
        {value.text && (
          <button
            type="button"
            onClick={() => onChange({ text: "", source: undefined })}
            aria-label="Clear calories"
            className="inline-flex items-center justify-center min-h-11 min-w-11 rounded-xl border-2 border-stone-900 dark:border-stone-700 bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 hover:bg-stone-200 dark:hover:bg-stone-700"
          >
            <X size={14} weight="bold" />
          </button>
        )}
        <button
          type="button"
          onClick={lookUp}
          disabled={query.length < 2 || isSearching}
          className="inline-flex items-center justify-center gap-1.5 min-h-11 px-3 rounded-xl border-2 border-stone-900 dark:border-stone-700 bg-white dark:bg-stone-800 text-xs font-black text-stone-900 dark:text-stone-100 shadow-brutal-xs hover:bg-amber-100 dark:hover:bg-stone-700 disabled:opacity-50 whitespace-nowrap"
        >
          <MagnifyingGlass size={14} weight="bold" aria-hidden />
          {isSearching ? "Looking…" : "Look up"}
        </button>
      </div>

      <p id={hintId} className="mt-1.5 text-xs font-medium text-stone-600 dark:text-stone-400">
        {isInvalid
          ? `Use a number from 0 to ${MAX_KCAL}.`
          : value.source
            ? `From ${value.source}.`
            : value.text
              ? "Entered by you."
              : "Type it from the packet, or look it up."}
      </p>

      <div aria-live="polite">
        {lookupMessage && <p className="mt-2 text-xs font-semibold text-stone-700 dark:text-stone-300">{lookupMessage}</p>}
        {matches && matches.length > 0 && (
          <div className="mt-2 rounded-xl border-2 border-stone-900 dark:border-stone-700 bg-white dark:bg-stone-900 overflow-hidden">
            <p className="px-3 pt-2 pb-1 text-xs font-bold text-stone-600 dark:text-stone-400">
              Pick the closest match. Values are for 100 g as described.
            </p>
            <ul className="max-h-56 overflow-y-auto">
              {matches.map((m) => (
                <li key={m.fdcId} className="border-t border-stone-200 dark:border-stone-800">
                  <button
                    type="button"
                    onClick={() => {
                      onChange({ text: String(m.kcalPer100g), source: m.source });
                      setMatches(null);
                    }}
                    className="w-full min-h-11 flex items-center justify-between gap-3 px-3 py-2 text-left hover:bg-amber-50 dark:hover:bg-stone-800"
                  >
                    <span className="text-sm font-semibold text-stone-900 dark:text-stone-100">{m.description}</span>
                    <span className="shrink-0 text-xs font-black text-stone-700 dark:text-stone-300">{Math.round(m.kcalPer100g)} kcal</span>
                  </button>
                </li>
              ))}
            </ul>
            <p className="px-3 py-1.5 border-t border-stone-200 dark:border-stone-800 text-xs text-stone-500 dark:text-stone-400">
              Source: USDA FoodData Central
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
