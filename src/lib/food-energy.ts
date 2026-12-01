/**
 * Calories per 100 g from USDA FoodData Central (public domain data).
 *
 * Only the Foundation and SR Legacy data sets are searched: both describe generic
 * foods (not branded products) and report every nutrient per 100 g of food.
 * The search text is the item name the person typed. Nothing else about them is sent.
 */

export const FOOD_ENERGY_SOURCE = "USDA FoodData Central";

/** Items per "Fill in calories" request. Small, so one request finishes well inside the function time limit. */
export const FOOD_BATCH_SIZE = 8;

export interface FoodEnergyMatch {
  fdcId: number;
  description: string;
  kcalPer100g: number;
  /** Ready to store as the item's kcalSource. */
  source: string;
}

type FdcNutrient = { nutrientId?: number; nutrientNumber?: string; unitName?: string; value?: number };
type FdcFood = { fdcId?: number; description?: string; foodNutrients?: FdcNutrient[] };

const MAX_QUERY = 80;
const MAX_MATCHES = 12;
const KJ_PER_KCAL = 4.184;
// Energy, in order of preference: kcal (1008), Atwater specific (2048), Atwater general (2047), kJ (1062).
const KCAL_IDS = [1008, 2048, 2047];
const KJ_ID = 1062;

/** Trims and collapses the search text. Returns undefined when nothing searchable is left. */
export function cleanFoodQuery(raw: string | null | undefined): string | undefined {
  if (typeof raw !== "string") return undefined;
  const cleaned = raw.replace(/[^\p{L}\p{N}\s,'-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, MAX_QUERY);
  return cleaned.length >= 2 ? cleaned : undefined;
}

/** kcal per 100 g for one FoodData Central food, or undefined when it has no energy value. */
export function kcalFromFood(food: FdcFood): number | undefined {
  const nutrients = food.foodNutrients ?? [];
  for (const id of KCAL_IDS) {
    const n = nutrients.find((x) => x.nutrientId === id && typeof x.value === "number");
    if (n && n.unitName?.toUpperCase() === "KCAL") return Math.round(n.value! * 10) / 10;
  }
  const kj = nutrients.find((x) => x.nutrientId === KJ_ID && typeof x.value === "number");
  if (kj) return Math.round((kj.value! / KJ_PER_KCAL) * 10) / 10;
  return undefined;
}

/** Turns a search response into matches with an energy value, best first, no repeated names. */
export function parseFoodSearch(body: unknown): FoodEnergyMatch[] {
  const foods = (body as { foods?: FdcFood[] } | null)?.foods;
  if (!Array.isArray(foods)) return [];
  const seen = new Set<string>();
  const matches: FoodEnergyMatch[] = [];
  for (const food of foods) {
    const description = typeof food.description === "string" ? food.description.trim() : "";
    const kcal = kcalFromFood(food);
    if (!description || kcal === undefined || typeof food.fdcId !== "number") continue;
    const key = description.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    matches.push({
      fdcId: food.fdcId,
      description,
      kcalPer100g: kcal,
      source: `${FOOD_ENERGY_SOURCE}: ${description}`.slice(0, 200),
    });
    if (matches.length >= MAX_MATCHES) break;
  }
  return matches;
}

const WORD = /[\p{L}\p{N}]+/gu;
// Words that describe a state of the food, not the food. They don't count as a match
// on their own, but a cooked or plain form is a better default than a dried powder.
const PREFERRED = ["cooked", "boiled", "raw", "fresh"];
const AVOIDED = ["dried", "dehydrated", "powder", "flour", "puffed", "babyfood", "infant", "frozen", "canned", "imitation"];

function words(text: string): string[] {
  return (text.toLowerCase().match(WORD) ?? []).map((w) => (w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w));
}

/**
 * Puts the closest matches first. USDA's own order favours odd entries ("Rice, white,
 * puffed" for "white rice"), so: most of the searched words present, then plain or cooked
 * forms over dried or processed ones, then the shorter description.
 */
export function rankMatches(query: string, matches: FoodEnergyMatch[]): FoodEnergyMatch[] {
  const wanted = words(query);
  const score = (m: FoodEnergyMatch) => {
    const have = new Set(words(m.description));
    const hits = wanted.filter((w) => have.has(w)).length;
    const preferred = PREFERRED.some((w) => have.has(w)) ? 1 : 0;
    const avoided = AVOIDED.filter((w) => have.has(w) && !wanted.includes(w)).length;
    return hits * 10 + preferred * 2 - avoided * 4;
  };
  return matches
    .map((m, i) => ({ m, i, s: score(m) }))
    .sort((a, b) => b.s - a.s || a.m.description.length - b.m.description.length || a.i - b.i)
    .map((x) => x.m);
}

const FILLER = new Set(["with", "and", "or", "of", "in", "on", "the", "a", "for"]);

/**
 * Share of the searched words (ignoring "with", "and"...) found in a match, 0 to 1.
 * "Fill in calories" only preselects a match that covers more than half of them.
 */
export function matchStrength(query: string, description: string): number {
  const wanted = words(query).filter((w) => !FILLER.has(w));
  if (wanted.length === 0) return 0;
  const have = new Set(words(description));
  return wanted.filter((w) => have.has(w)).length / wanted.length;
}

export type FoodEnergyResult =
  | { ok: true; matches: FoodEnergyMatch[] }
  | { ok: false; reason: "not_configured" | "unavailable" };

const CACHE_MS = 24 * 60 * 60 * 1000;
const MAX_CACHED = 500;
const cache = new Map<string, { at: number; matches: FoodEnergyMatch[] }>();

/**
 * Searches FoodData Central. Uses FDC_API_KEY; outside production it falls back to the
 * shared DEMO_KEY, which allows only a few requests an hour. Results are kept for a day.
 */
export async function searchFoodEnergy(
  query: string,
  options: { apiKey?: string; fetchImpl?: typeof fetch; now?: () => number } = {}
): Promise<FoodEnergyResult> {
  const apiKey = options.apiKey ?? process.env.FDC_API_KEY ?? (process.env.NODE_ENV === "production" ? undefined : "DEMO_KEY");
  if (!apiKey) return { ok: false, reason: "not_configured" };
  const now = options.now ?? Date.now;
  const key = query.toLowerCase();

  const hit = cache.get(key);
  if (hit && now() - hit.at < CACHE_MS) return { ok: true, matches: hit.matches };

  const url = new URL("https://api.nal.usda.gov/fdc/v1/foods/search");
  url.searchParams.set("query", query);
  url.searchParams.set("dataType", "Foundation,SR Legacy");
  url.searchParams.set("pageSize", "25");

  try {
    const res = await (options.fetchImpl ?? fetch)(url, {
      // The key goes in a header so it never shows up in request logs as part of the URL.
      headers: { "X-Api-Key": apiKey, Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    if (!res.ok) return { ok: false, reason: "unavailable" };
    const matches = rankMatches(query, parseFoodSearch(await res.json()));
    if (cache.size >= MAX_CACHED) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    cache.set(key, { at: now(), matches });
    return { ok: true, matches };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}

/** For tests. */
export function clearFoodEnergyCache(): void {
  cache.clear();
}
