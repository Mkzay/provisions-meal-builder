import { getSql } from "./db";
import { ensureSchema } from "./db-schema";
import { Account } from "./owner-authorization";
import { MealLogEntry, MealRating, RatedMealRecord } from "./types";

/**
 * Logs a built or ready meal for the account.
 */
export async function logDbMeal(
  entry: MealLogEntry,
  account: Account
): Promise<{ success: boolean; id?: string }> {
  const sql = getSql();

  const mealName =
    entry.source === "Ready Meal"
      ? entry.readyMeal || "Ready Meal"
      : [entry.mainIngredient, entry.protein].filter(Boolean).join(" + ") || "Built Meal";

  if (!sql) {
    return { success: true, id: `local-log-${Date.now()}` };
  }

  try {
    await ensureSchema();

    const dateVal = entry.date || new Date().toISOString().split("T")[0];

    const rows = await sql`
      INSERT INTO meal_logs (
        user_id,
        owner,
        meal_name,
        meal_type,
        source,
        main_ingredient,
        protein,
        supplementary,
        ready_meal,
        date,
        had_leftovers,
        rating,
        logged_at
      )
      VALUES (
        ${account.userId},
        ${account.ownerName},
        ${mealName},
        ${entry.mealType},
        ${entry.source},
        ${entry.mainIngredient || null},
        ${entry.protein || null},
        ${entry.supplementary || null},
        ${entry.readyMeal || null},
        ${dateVal},
        ${Boolean(entry.hadLeftovers)},
        ${entry.rating || null},
        NOW()
      )
      RETURNING id;
    `;

    return { success: true, id: String(rows[0].id) };
  } catch (error) {
    console.error("Error logging meal to Postgres:", error);
    return { success: false };
  }
}

/**
 * Sets the rating on one of the account's logged meals.
 */
export async function updateDbMealRating(
  logId: string,
  rating: MealRating,
  account: Account
): Promise<{ success: boolean }> {
  const sql = getSql();
  if (!sql) return { success: true };

  const numericId = parseInt(logId, 10);
  if (isNaN(numericId)) {
    return { success: true };
  }

  try {
    await ensureSchema();

    await sql`
      UPDATE meal_logs
      SET rating = ${rating}
      WHERE id = ${numericId} AND user_id = ${account.userId};
    `;

    return { success: true };
  } catch (error) {
    console.error("Error updating meal rating in Postgres:", error);
    return { success: false };
  }
}

/**
 * Fetches the account's rated meals.
 */
export async function fetchDbOwnerMealRatings(account: Account): Promise<RatedMealRecord[]> {
  const sql = getSql();
  if (!sql) return [];

  try {
    await ensureSchema();

    const rows = await sql`
      SELECT id, owner, main_ingredient, protein, rating
      FROM meal_logs
      WHERE user_id = ${account.userId}
        AND rating IS NOT NULL
        AND main_ingredient IS NOT NULL
        AND protein IS NOT NULL
      ORDER BY logged_at DESC;
    `;

    return rows.map((r) => ({
      id: String(r.id),
      baseName: r.main_ingredient,
      proteinName: r.protein,
      rating: r.rating as MealRating,
      owner: r.owner,
    }));
  } catch (error) {
    console.error("Error fetching meal ratings from Postgres:", error);
    return [];
  }
}
