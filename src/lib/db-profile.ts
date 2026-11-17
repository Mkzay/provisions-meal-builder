import { getSql } from "./db";
import { ensureSchema } from "./db-schema";
import { Account } from "./owner-authorization";
import { MealProfile, NutrientTag, UserGoal, WeightLogEntry } from "./types";

// Errors in this module are logged without their payload: it handles goal, height and weight.

function toIsoDay(value: unknown): string {
  return typeof value === "string" ? value.split("T")[0] : new Date(value as Date).toISOString().split("T")[0];
}

/**
 * Fetches the account's meal profile.
 */
export async function fetchDbMealProfile(account: Account): Promise<MealProfile | null> {
  const sql = getSql();
  if (!sql) return null;

  try {
    await ensureSchema();

    const rows = await sql`
      SELECT owner, goal, height, weight, nutrient_priorities, meals_per_day, updated_at
      FROM meal_profiles
      WHERE user_id = ${account.userId}
      LIMIT 1;
    `;

    if (rows.length === 0) return null;

    const row = rows[0];
    return {
      owner: account.ownerName,
      goal: row.goal as UserGoal,
      height: row.height ? Number(row.height) : undefined,
      weight: row.weight ? Number(row.weight) : undefined,
      nutrientPriorities: (row.nutrient_priorities || []) as NutrientTag[],
      mealsPerDay: row.meals_per_day ? Number(row.meals_per_day) : 4,
      updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
    };
  } catch {
    console.error("Error fetching meal profile from Postgres");
    return null;
  }
}

/**
 * Saves or updates the account's meal profile.
 */
export async function saveDbMealProfile(
  profile: {
    goal: UserGoal;
    height?: number;
    weight?: number;
    nutrientPriorities?: NutrientTag[];
    mealsPerDay?: number;
  },
  account: Account
): Promise<{ success: boolean; profile: MealProfile }> {
  const sql = getSql();

  const optimisticProfile: MealProfile = {
    owner: account.ownerName,
    goal: profile.goal,
    height: profile.height,
    weight: profile.weight,
    nutrientPriorities: profile.nutrientPriorities || [],
    mealsPerDay: profile.mealsPerDay || 4,
    updatedAt: new Date().toISOString(),
  };

  if (!sql) {
    return { success: true, profile: optimisticProfile };
  }

  try {
    await ensureSchema();

    await sql`
      INSERT INTO meal_profiles (
        user_id,
        owner,
        goal,
        height,
        weight,
        nutrient_priorities,
        meals_per_day,
        updated_at
      )
      VALUES (
        ${account.userId},
        ${account.ownerName},
        ${profile.goal},
        ${profile.height ?? null},
        ${profile.weight ?? null},
        ${profile.nutrientPriorities || []}::text[],
        ${profile.mealsPerDay ?? 4},
        NOW()
      )
      ON CONFLICT (user_id) DO UPDATE
      SET owner = EXCLUDED.owner,
          goal = EXCLUDED.goal,
          height = EXCLUDED.height,
          weight = EXCLUDED.weight,
          nutrient_priorities = EXCLUDED.nutrient_priorities,
          meals_per_day = EXCLUDED.meals_per_day,
          updated_at = NOW();
    `;

    return { success: true, profile: optimisticProfile };
  } catch {
    console.error("Error saving meal profile to Postgres");
    return { success: false, profile: optimisticProfile };
  }
}

/**
 * Fetches the account's progress log, newest first.
 */
export async function fetchDbWeightLogs(account: Account): Promise<WeightLogEntry[]> {
  const sql = getSql();
  if (!sql) return [];

  try {
    await ensureSchema();

    const rows = await sql`
      SELECT id, weight, date, unit, created_at
      FROM weight_logs
      WHERE user_id = ${account.userId}
      ORDER BY date DESC, id DESC;
    `;

    return rows.map((r) => ({
      id: String(r.id),
      owner: account.ownerName,
      weight: Number(r.weight),
      date: toIsoDay(r.date),
      unit: r.unit || "kg",
      createdAt: r.created_at ? new Date(r.created_at).toISOString() : undefined,
    }));
  } catch {
    console.error("Error fetching weight logs from Postgres");
    return [];
  }
}

/**
 * Adds an entry to the account's progress log.
 */
export async function addDbWeightLogEntry(
  account: Account,
  weight: number,
  date?: string
): Promise<{ success: boolean; entry?: WeightLogEntry }> {
  const sql = getSql();
  const entryDate = date || new Date().toISOString().split("T")[0];

  if (!sql) {
    return {
      success: true,
      entry: { id: `local-${Date.now()}`, owner: account.ownerName, weight, date: entryDate, unit: "kg" },
    };
  }

  try {
    await ensureSchema();

    const rows = await sql`
      INSERT INTO weight_logs (user_id, owner, weight, date, unit, created_at)
      VALUES (${account.userId}, ${account.ownerName}, ${weight}, ${entryDate}, 'kg', NOW())
      RETURNING id, weight, date, unit, created_at;
    `;

    const r = rows[0];
    return {
      success: true,
      entry: {
        id: String(r.id),
        owner: account.ownerName,
        weight: Number(r.weight),
        date: toIsoDay(r.date),
        unit: r.unit || "kg",
        createdAt: r.created_at ? new Date(r.created_at).toISOString() : undefined,
      },
    };
  } catch {
    console.error("Error adding weight log to Postgres");
    return { success: false };
  }
}

/**
 * Deletes one entry from the account's progress log.
 */
export async function deleteDbWeightLogEntry(
  id: string,
  account: Account
): Promise<{ success: boolean }> {
  const sql = getSql();
  if (!sql) return { success: true };

  try {
    await ensureSchema();

    await sql`
      DELETE FROM weight_logs
      WHERE id = ${Number(id) || 0} AND user_id = ${account.userId};
    `;

    return { success: true };
  } catch {
    console.error("Error deleting weight log from Postgres");
    return { success: false };
  }
}
