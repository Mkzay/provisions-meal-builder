import {
  AddSupplyInput,
  CreateSavedRecipeInput,
  IngredientRole,
  LeftoverDecision,
  MealLogEntry,
  MealRating,
  MealSource,
  MealType,
  NutrientTag,
  UpdateSavedRecipeInput,
  UserGoal,
} from "./types";

/**
 * Input validation for every API route. Each parser takes the raw JSON body and
 * returns a clean value built field by field, so unknown keys never reach the
 * database layer. The owner is never read from the body; routes take it from the session.
 */
export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

export const MEAL_TYPES: readonly MealType[] = ["Breakfast", "Lunch", "Dinner", "Snack"];
export const NUTRIENT_TAGS: readonly NutrientTag[] = ["High Fiber", "High Protein", "High Carb", "High Fat"];
const ROLES: readonly IngredientRole[] = ["Main", "Protein", "Supplementary"];
const SOURCES: readonly MealSource[] = ["Ready Meal", "Built"];
const RATINGS: readonly MealRating[] = ["Liked", "Neutral", "Disliked"];
const GOALS: readonly UserGoal[] = ["Lose weight", "Gain weight", "Eat healthier", "Eat more food generally"];

const MAX_NAME = 120;
const MAX_ID = 200;
const MAX_LIST = 20;
const MAX_URL = 500;
const MAX_SOURCE = 200;
/** Pure fat is about 900 kcal per 100 g, so nothing real goes above this. */
export const MAX_KCAL_PER_100G = 950;
const CLIENT_ITEM_ID = /^(ing|ready)-[A-Za-z0-9-]{8,64}$/;

/** An id the device made for a new item. Must carry the prefix for its kind. */
export function parseClientItemId(value: unknown, kind: "ingredient" | "ready_meal"): string | undefined {
  if (typeof value !== "string" || !CLIENT_ITEM_ID.test(value)) return undefined;
  return value.startsWith(kind === "ingredient" ? "ing-" : "ready-") ? value : undefined;
}

/** kcal per 100 g: a number from 0 to MAX_KCAL_PER_100G, rounded to one decimal. null clears it. */
function kcal(value: unknown): number | null | undefined {
  if (value === null) return null;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > MAX_KCAL_PER_100G) return undefined;
  return Math.round(value * 10) / 10;
}

type Body = Record<string, unknown>;

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

function asBody(value: unknown): Body | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Body) : null;
}

function text(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed && trimmed.length <= max ? trimmed : undefined;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
  return typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : undefined;
}

function listOf<T extends string>(value: unknown, allowed: readonly T[]): T[] | undefined {
  if (!Array.isArray(value) || value.length > allowed.length) return undefined;
  const items = value.map((item) => oneOf(item, allowed));
  if (items.some((item) => item === undefined)) return undefined;
  return Array.from(new Set(items as T[]));
}

function textList(value: unknown, max: number, allowEmptyItems = false): string[] | undefined {
  if (!Array.isArray(value) || value.length > MAX_LIST) return undefined;
  const items: string[] = [];
  for (const item of value) {
    if (typeof item !== "string" || item.length > max) return undefined;
    const trimmed = item.trim();
    if (!trimmed && !allowEmptyItems) return undefined;
    items.push(trimmed);
  }
  return items;
}

/** True when a present field failed its check (absent fields are fine). */
function invalid(raw: unknown, parsed: unknown): boolean {
  return raw !== undefined && raw !== null && raw !== "" && parsed === undefined;
}

function isoDay(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const day = value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return undefined;
  const time = Date.parse(`${day}T00:00:00Z`);
  if (Number.isNaN(time)) return undefined;
  return new Date(time).toISOString().slice(0, 10) === day ? day : undefined;
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function numberIn(value: unknown, min: number, max: number): number | undefined {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  return Number.isFinite(n) && n > min && n <= max ? n : undefined;
}

function httpUrl(value: unknown): string | undefined {
  const raw = text(value, MAX_URL);
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

export function parseId(value: unknown): string | undefined {
  return text(value, MAX_ID);
}

export function parseName(value: unknown): string | undefined {
  return text(value, MAX_NAME);
}

export function parseSupplyCreate(raw: unknown, owner: string): Parsed<AddSupplyInput> {
  const body = asBody(raw);
  if (!body) return fail("Invalid payload");
  const kind = oneOf(body.kind, ["ingredient", "ready_meal"] as const);
  const name = text(body.name, MAX_NAME);
  if (!kind || !name) return fail("Invalid payload: name and kind are required");
  const role = oneOf(body.role, ROLES);
  const mealTypes = body.mealTypes === undefined ? [] : listOf(body.mealTypes, MEAL_TYPES);
  if (invalid(body.role, role) || !mealTypes) return fail("Invalid payload: role or mealTypes");
  if (body.available !== undefined && typeof body.available !== "boolean") return fail("Invalid payload: available");
  const id = body.id === undefined ? undefined : parseClientItemId(body.id, kind);
  if (invalid(body.id, id)) return fail("Invalid payload: id");
  return { ok: true, value: { id, kind, name, role, mealTypes, available: body.available as boolean | undefined, owner } };
}

export type SupplyUpdate = {
  id: string;
  available?: boolean;
  name?: string;
  role?: IngredientRole;
  mealTypes?: MealType[];
  /** null clears the value. */
  kcalPer100g?: number | null;
  kcalSource?: string | null;
};

export function parseSupplyUpdate(raw: unknown): Parsed<SupplyUpdate> {
  const body = asBody(raw);
  const id = body ? text(body.id, MAX_ID) : undefined;
  if (!body || !id) return fail("Invalid payload: id is required");
  const name = text(body.name, MAX_NAME);
  const role = oneOf(body.role, ROLES);
  const mealTypes = body.mealTypes === undefined ? undefined : listOf(body.mealTypes, MEAL_TYPES);
  if (invalid(body.name, name) || invalid(body.role, role) || invalid(body.mealTypes, mealTypes)) {
    return fail("Invalid payload: name, role or mealTypes");
  }
  if (body.available !== undefined && typeof body.available !== "boolean") return fail("Invalid payload: available");
  const kcalPer100g = body.kcalPer100g === undefined ? undefined : kcal(body.kcalPer100g);
  if (body.kcalPer100g !== undefined && kcalPer100g === undefined) return fail("Invalid payload: kcalPer100g");
  const kcalSource = body.kcalSource === null ? null : text(body.kcalSource, MAX_SOURCE);
  if (invalid(body.kcalSource, kcalSource)) return fail("Invalid payload: kcalSource");
  return {
    ok: true,
    value: { id, name, role, mealTypes, available: body.available as boolean | undefined, kcalPer100g, kcalSource },
  };
}

export function parseMealLog(raw: unknown, owner: string): Parsed<MealLogEntry> {
  const body = asBody(raw);
  if (!body) return fail("Invalid payload");
  const mealType = oneOf(body.mealType, MEAL_TYPES);
  const source = oneOf(body.source, SOURCES);
  if (!mealType || !source) return fail("Missing required meal fields (mealType, source)");
  const mainIngredient = text(body.mainIngredient, MAX_NAME);
  const protein = text(body.protein, MAX_NAME);
  const supplementary = text(body.supplementary, MAX_NAME * 6);
  const readyMeal = text(body.readyMeal, MAX_NAME);
  const rating = oneOf(body.rating, RATINGS);
  if (
    invalid(body.mainIngredient, mainIngredient) ||
    invalid(body.protein, protein) ||
    invalid(body.supplementary, supplementary) ||
    invalid(body.readyMeal, readyMeal) ||
    invalid(body.rating, rating)
  ) {
    return fail("Invalid meal fields");
  }
  return {
    ok: true,
    value: {
      mealType,
      source,
      mainIngredient,
      protein,
      supplementary,
      readyMeal,
      rating,
      date: isoDay(body.date) ?? today(),
      hadLeftovers: body.hadLeftovers === true,
      owner,
    },
  };
}

export function parseRatingUpdate(raw: unknown): Parsed<{ id: string; rating: MealRating }> {
  const body = asBody(raw);
  const id = body ? text(typeof body.id === "number" ? String(body.id) : body.id, 20) : undefined;
  const rating = body ? oneOf(body.rating, RATINGS) : undefined;
  if (!id || !/^\d+$/.test(id) || !rating) {
    return fail("Invalid payload: id and valid rating (Liked, Neutral, Disliked) required");
  }
  return { ok: true, value: { id, rating } };
}

export function parseLeftoverDecision(raw: unknown, owner: string): Parsed<LeftoverDecision> {
  const body = asBody(raw);
  if (!body) return fail("Invalid leftover decision payload");
  const source = oneOf(body.source, SOURCES);
  const mealType = oneOf(body.mealType, MEAL_TYPES);
  if (typeof body.hadLeftovers !== "boolean" || !source || !mealType) {
    return fail("Invalid leftover decision payload");
  }
  const readyMealId = text(body.readyMealId, MAX_ID);
  const newReadyMealId = body.newReadyMealId === undefined ? undefined : parseClientItemId(body.newReadyMealId, "ready_meal");
  if (invalid(body.newReadyMealId, newReadyMealId)) return fail("Invalid leftover decision payload");
  const customName = text(body.customName, MAX_NAME);
  const mainIngredient = text(body.mainIngredient, MAX_NAME);
  const protein = text(body.protein, MAX_NAME);
  if (
    invalid(body.readyMealId, readyMealId) ||
    invalid(body.customName, customName) ||
    invalid(body.mainIngredient, mainIngredient) ||
    invalid(body.protein, protein)
  ) {
    return fail("Invalid leftover decision payload");
  }
  return {
    ok: true,
    value: { hadLeftovers: body.hadLeftovers, source, mealType, readyMealId, newReadyMealId, customName, mainIngredient, protein, owner },
  };
}

export type ProfileInput = {
  goal: UserGoal;
  height?: number;
  weight?: number;
  nutrientPriorities?: NutrientTag[];
  mealsPerDay?: number;
};

export function parseProfile(raw: unknown): Parsed<ProfileInput> {
  const body = asBody(raw);
  if (!body) return fail("Invalid payload");
  const goal = oneOf(body.goal, GOALS);
  if (!goal) return fail("Goal is required");
  const height = numberIn(body.height, 0, 300);
  const weight = numberIn(body.weight, 0, 700);
  const nutrientPriorities =
    body.nutrientPriorities === undefined || body.nutrientPriorities === null
      ? undefined
      : listOf(body.nutrientPriorities, NUTRIENT_TAGS);
  const mealsPerDay = numberIn(body.mealsPerDay, 0, 6);
  if (invalid(body.nutrientPriorities, nutrientPriorities)) return fail("Invalid nutrient priorities");
  if (mealsPerDay !== undefined && !Number.isInteger(mealsPerDay)) return fail("Invalid meals per day");
  return { ok: true, value: { goal, height, weight, nutrientPriorities, mealsPerDay } };
}

export function parseWeightEntry(raw: unknown): Parsed<{ weight: number; date: string }> {
  const body = asBody(raw);
  if (!body) return fail("Invalid payload");
  const weight = numberIn(body.weight, 0, 700);
  if (weight === undefined) return fail("Valid weight number is required");
  const date = body.date === undefined || body.date === null || body.date === "" ? today() : isoDay(body.date);
  if (!date) return fail("Valid date is required");
  return { ok: true, value: { weight, date } };
}

function parseRecipeFields(body: Body): UpdateSavedRecipeInput | null {
  const name = text(body.name, MAX_NAME);
  const mealTypes = body.mealTypes === undefined ? undefined : listOf(body.mealTypes, MEAL_TYPES);
  const mainIngredientId = text(body.mainIngredientId, MAX_ID);
  const mainIngredientName = text(body.mainIngredientName, MAX_NAME);
  const proteinId = text(body.proteinId, MAX_ID);
  const supplementaryId = text(body.supplementaryId, MAX_ID);
  const proteinIds = body.proteinIds === undefined ? undefined : textList(body.proteinIds, MAX_ID);
  const supplementaryIds = body.supplementaryIds === undefined ? undefined : textList(body.supplementaryIds, MAX_ID);
  const proteinNames = body.proteinNames === undefined ? undefined : textList(body.proteinNames, MAX_NAME, true);
  const supplementaryNames =
    body.supplementaryNames === undefined ? undefined : textList(body.supplementaryNames, MAX_NAME, true);
  const sourceUrl = httpUrl(body.sourceUrl);

  const bad =
    invalid(body.name, name) ||
    invalid(body.mealTypes, mealTypes) ||
    invalid(body.mainIngredientId, mainIngredientId) ||
    invalid(body.mainIngredientName, mainIngredientName) ||
    invalid(body.proteinId, proteinId) ||
    invalid(body.supplementaryId, supplementaryId) ||
    invalid(body.proteinIds, proteinIds) ||
    invalid(body.supplementaryIds, supplementaryIds) ||
    invalid(body.proteinNames, proteinNames) ||
    invalid(body.supplementaryNames, supplementaryNames) ||
    invalid(body.sourceUrl, sourceUrl);
  if (bad) return null;

  return {
    name,
    mealTypes,
    mainIngredientId,
    mainIngredientName,
    proteinId,
    proteinIds,
    proteinNames,
    supplementaryId,
    supplementaryIds,
    supplementaryNames,
    sourceUrl,
  };
}

export function parseRecipeCreate(raw: unknown, owner: string): Parsed<CreateSavedRecipeInput> {
  const body = asBody(raw);
  const fields = body ? parseRecipeFields(body) : null;
  if (!fields || !fields.name || !fields.mainIngredientId || !fields.mealTypes || fields.mealTypes.length === 0) {
    return fail("Invalid recipe payload: name, mainIngredientId, and mealTypes are required");
  }
  return { ok: true, value: { ...fields, name: fields.name, mealTypes: fields.mealTypes, owner } };
}

export function parseRecipeUpdate(raw: unknown): Parsed<{ id: string; updates: UpdateSavedRecipeInput }> {
  const body = asBody(raw);
  const id = body ? text(body.id, MAX_ID) : undefined;
  if (!body || !id) return fail("Recipe ID is required for update");
  const fields = parseRecipeFields(body);
  if (!fields) return fail("Invalid recipe payload");
  if (fields.mealTypes && fields.mealTypes.length === 0) return fail("Invalid recipe payload");
  return { ok: true, value: { id, updates: fields } };
}

/** Reads a JSON body without throwing; malformed JSON becomes null. */
export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}
