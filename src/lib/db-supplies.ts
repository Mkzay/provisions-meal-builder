import { randomUUID } from "node:crypto";
import { getSql } from "./db";
import { ensureSchema } from "./db-schema";
import { resolveLeftoverAction } from "./flow-logic";
import { Account } from "./owner-authorization";
import { SEED_CATALOGUE } from "./seed-data";
import {
  AddSupplyInput,
  Ingredient,
  IngredientRole,
  KitchenCatalogue,
  LeftoverDecision,
  MealType,
  NutrientTag,
  ReadyMeal,
} from "./types";

/** Postgres NUMERIC arrives as a string. Leaves both fields out when no value is set. */
function energyFromRow(r: Record<string, unknown>): { kcalPer100g?: number; kcalSource?: string } {
  const value = r.kcal_per_100g === null || r.kcal_per_100g === undefined ? NaN : Number(r.kcal_per_100g);
  if (!Number.isFinite(value)) return {};
  return { kcalPer100g: value, kcalSource: typeof r.kcal_source === "string" ? r.kcal_source : undefined };
}

/**
 * Inserts a new item under the id the device made, so changes queued offline against
 * that id still land. Sending the same item twice (a retried request) is not a duplicate.
 * If the id is somehow taken by another account, the item gets a fresh id instead.
 */
async function insertWithClientId(
  clientId: string | undefined,
  prefix: "ing" | "ready",
  insert: (id: string) => Promise<Record<string, unknown>[]>,
  ownedByAccount: (id: string) => Promise<Record<string, unknown>[]>
): Promise<string> {
  if (clientId) {
    if ((await insert(clientId)).length > 0) return clientId;
    if ((await ownedByAccount(clientId)).length > 0) return clientId;
  }
  const id = `${prefix}-${randomUUID()}`;
  await insert(id);
  return id;
}

function emptyCatalogue(isCachedFallback: boolean): KitchenCatalogue {
  return { ingredients: [], readyMeals: [], lastSynced: new Date().toISOString(), isCachedFallback };
}

/**
 * Fetches the account's ingredients and ready meals.
 * New accounts start with an empty pantry (starter staples are opt-in).
 */
export async function fetchDbCatalogue(account: Account): Promise<KitchenCatalogue> {
  const sql = getSql();
  if (!sql) {
    return {
      ...emptyCatalogue(true),
      ingredients: SEED_CATALOGUE.ingredients.map((i) => ({ ...i, owner: account.ownerName })),
    };
  }

  try {
    await ensureSchema();

    const ingRows = await sql`
      SELECT id, owner, name, category, available, meal_types, nutrient_tags, kcal_per_100g, kcal_source
      FROM pantry_ingredients
      WHERE user_id = ${account.userId}
      ORDER BY name ASC;
    `;

    const mealRows = await sql`
      SELECT id, owner, name, available, meal_types, nutrient_tags, kcal_per_100g, kcal_source
      FROM ready_meals
      WHERE user_id = ${account.userId}
      ORDER BY name ASC;
    `;

    const ingredients: Ingredient[] = ingRows.map((r) => ({
      id: r.id,
      name: r.name,
      role: r.category as IngredientRole,
      owner: r.owner,
      available: Boolean(r.available),
      mealTypes: (r.meal_types || []) as MealType[],
      nutrientTags: (r.nutrient_tags || []) as NutrientTag[],
      ...energyFromRow(r),
    }));

    const readyMeals: ReadyMeal[] = mealRows.map((r) => ({
      id: r.id,
      name: r.name,
      owner: r.owner,
      available: Boolean(r.available),
      mealTypes: (r.meal_types || []) as MealType[],
      nutrientTags: (r.nutrient_tags || []) as NutrientTag[],
      ...energyFromRow(r),
    }));

    return { ingredients, readyMeals, lastSynced: new Date().toISOString(), isCachedFallback: false };
  } catch (error) {
    // Fail loudly: an empty answer here would replace the kitchen saved on the device with nothing.
    console.error("Error fetching catalogue from Neon DB:", error);
    throw error;
  }
}

/**
 * Adds the starter ingredients to the account's pantry (opt-in; ingredients only,
 * never ready meals). Items the account already has, by name, are left alone.
 */
export async function seedStarterPantryForOwner(account: Account): Promise<void> {
  const sql = getSql();
  if (!sql) return;

  await ensureSchema();

  for (const ing of SEED_CATALOGUE.ingredients) {
    await sql`
      INSERT INTO pantry_ingredients (id, user_id, owner, name, category, available, meal_types, nutrient_tags)
      SELECT
        ${`ing-${randomUUID()}`},
        ${account.userId},
        ${account.ownerName},
        ${ing.name},
        ${ing.role},
        ${ing.available ?? true},
        ${ing.mealTypes || []}::text[],
        ${ing.nutrientTags || []}::text[]
      WHERE NOT EXISTS (
        SELECT 1 FROM pantry_ingredients
        WHERE user_id = ${account.userId} AND LOWER(name) = LOWER(${ing.name})
      );
    `;
  }
}

/**
 * Adds an ingredient or ready meal to the account's kitchen.
 */
export async function addDbSupply(
  input: AddSupplyInput,
  account: Account
): Promise<{ success: boolean; id?: string }> {
  const sql = getSql();
  if (!sql) {
    return { success: true, id: `local-${Date.now()}` };
  }

  try {
    await ensureSchema();
    const cleanName = input.name.trim();
    const available = input.available !== undefined ? input.available : true;

    if (input.kind === "ingredient") {
      const id = await insertWithClientId(
        input.id,
        "ing",
        (newId) => sql`
          INSERT INTO pantry_ingredients (id, user_id, owner, name, category, available, meal_types, nutrient_tags)
          VALUES (
            ${newId},
            ${account.userId},
            ${account.ownerName},
            ${cleanName},
            ${input.role || "Main"},
            ${available},
            ${input.mealTypes || []}::text[],
            '{}'
          )
          ON CONFLICT (id) DO NOTHING
          RETURNING id;
        `,
        (existingId) => sql`SELECT 1 FROM pantry_ingredients WHERE id = ${existingId} AND user_id = ${account.userId} LIMIT 1;`
      );
      return { success: true, id };
    }

    if (input.kind === "ready_meal") {
      const id = await insertWithClientId(
        input.id,
        "ready",
        (newId) => sql`
          INSERT INTO ready_meals (id, user_id, owner, name, available, meal_types, nutrient_tags)
          VALUES (
            ${newId},
            ${account.userId},
            ${account.ownerName},
            ${cleanName},
            ${available},
            ${input.mealTypes || []}::text[],
            '{}'
          )
          ON CONFLICT (id) DO NOTHING
          RETURNING id;
        `,
        (existingId) => sql`SELECT 1 FROM ready_meals WHERE id = ${existingId} AND user_id = ${account.userId} LIMIT 1;`
      );
      return { success: true, id };
    }

    return { success: false };
  } catch (error) {
    console.error("Failed to add supply to Postgres:", error);
    throw error;
  }
}

/**
 * Toggles availability of one of the account's ingredients or ready meals.
 */
export async function updateDbSupplyAvailability(
  id: string,
  available: boolean,
  account: Account
): Promise<{ success: boolean }> {
  const sql = getSql();
  if (!sql) return { success: true };

  try {
    await ensureSchema();

    await sql`
      UPDATE pantry_ingredients
      SET available = ${available}, updated_at = NOW()
      WHERE id = ${id} AND user_id = ${account.userId};
    `;

    await sql`
      UPDATE ready_meals
      SET available = ${available}, updated_at = NOW()
      WHERE id = ${id} AND user_id = ${account.userId};
    `;

    return { success: true };
  } catch (error) {
    console.error("Failed to update supply availability in Postgres:", error);
    throw error;
  }
}

/**
 * Updates name, role, meal types, availability or energy of one of the account's items.
 * For energy, undefined leaves it alone and null clears it.
 */
export async function updateDbSupply(
  id: string,
  updates: {
    name?: string;
    role?: string;
    mealTypes?: MealType[];
    available?: boolean;
    kcalPer100g?: number | null;
    kcalSource?: string | null;
  },
  account: Account
): Promise<{ success: boolean }> {
  const sql = getSql();
  if (!sql) return { success: true };

  try {
    await ensureSchema();

    const ingCheck = await sql`
      SELECT id, name, category, meal_types, available, kcal_per_100g, kcal_source FROM pantry_ingredients
      WHERE id = ${id} AND user_id = ${account.userId}
      LIMIT 1;
    `;

    if (ingCheck.length > 0) {
      const cur = ingCheck[0];
      const newName = updates.name !== undefined ? updates.name.trim() : cur.name;
      const newRole = updates.role !== undefined ? updates.role : cur.category;
      const newMealTypes = updates.mealTypes !== undefined ? updates.mealTypes : cur.meal_types;
      const newAvail = updates.available !== undefined ? updates.available : cur.available;
      const energy = nextEnergy(cur, updates);

      await sql`
        UPDATE pantry_ingredients
        SET
          name = ${newName},
          category = ${newRole},
          meal_types = ${newMealTypes}::text[],
          available = ${newAvail},
          kcal_per_100g = ${energy.kcal},
          kcal_source = ${energy.source},
          updated_at = NOW()
        WHERE id = ${id} AND user_id = ${account.userId};
      `;
      return { success: true };
    }

    const mealCheck = await sql`
      SELECT id, name, meal_types, available, kcal_per_100g, kcal_source FROM ready_meals
      WHERE id = ${id} AND user_id = ${account.userId}
      LIMIT 1;
    `;

    if (mealCheck.length > 0) {
      const cur = mealCheck[0];
      const newName = updates.name !== undefined ? updates.name.trim() : cur.name;
      const newMealTypes = updates.mealTypes !== undefined ? updates.mealTypes : cur.meal_types;
      const newAvail = updates.available !== undefined ? updates.available : cur.available;
      const energy = nextEnergy(cur, updates);

      await sql`
        UPDATE ready_meals
        SET
          name = ${newName},
          meal_types = ${newMealTypes}::text[],
          available = ${newAvail},
          kcal_per_100g = ${energy.kcal},
          kcal_source = ${energy.source},
          updated_at = NOW()
        WHERE id = ${id} AND user_id = ${account.userId};
      `;
      return { success: true };
    }

    return { success: false };
  } catch (error) {
    console.error("Failed to update supply in Postgres:", error);
    throw error;
  }
}

/** The energy columns after an update. Clearing the number clears where it came from too. */
export function nextEnergy(
  cur: Record<string, unknown>,
  updates: { kcalPer100g?: number | null; kcalSource?: string | null }
): { kcal: number | null; source: string | null } {
  const curKcal = cur.kcal_per_100g === null || cur.kcal_per_100g === undefined ? null : Number(cur.kcal_per_100g);
  const curSource = typeof cur.kcal_source === "string" ? cur.kcal_source : null;
  const kcal = updates.kcalPer100g !== undefined ? updates.kcalPer100g : curKcal;
  if (kcal === null) return { kcal: null, source: null };
  const source =
    updates.kcalSource !== undefined ? updates.kcalSource : updates.kcalPer100g !== undefined ? "Entered by you" : curSource;
  return { kcal, source };
}

/**
 * Deletes one of the account's items, by id or (when given) by name.
 */
export async function deleteDbSupply(
  id: string,
  account: Account,
  name?: string
): Promise<{ success: boolean }> {
  const sql = getSql();
  if (!sql) return { success: true };

  try {
    await ensureSchema();
    const cleanName = name?.trim().toLowerCase();

    if (cleanName) {
      await sql`DELETE FROM pantry_ingredients WHERE (id = ${id} OR LOWER(id) = ${id.toLowerCase()} OR LOWER(name) = ${cleanName}) AND user_id = ${account.userId};`;
      await sql`DELETE FROM ready_meals WHERE (id = ${id} OR LOWER(id) = ${id.toLowerCase()} OR LOWER(name) = ${cleanName}) AND user_id = ${account.userId};`;
    } else {
      await sql`DELETE FROM pantry_ingredients WHERE (id = ${id} OR LOWER(id) = ${id.toLowerCase()}) AND user_id = ${account.userId};`;
      await sql`DELETE FROM ready_meals WHERE (id = ${id} OR LOWER(id) = ${id.toLowerCase()}) AND user_id = ${account.userId};`;
    }

    return { success: true };
  } catch (error) {
    console.error("Failed to delete supply from Postgres:", error);
    throw error;
  }
}

/**
 * Applies a leftovers decision to the account's ready meals.
 */
export async function handleDbLeftoverDecision(
  decision: LeftoverDecision,
  account: Account
): Promise<{
  success: boolean;
  action: string;
  readyMealId?: string;
  newMealId?: string;
}> {
  const result = resolveLeftoverAction(decision);
  const sql = getSql();

  if (result.action === "none" || result.action === "keep_ready") {
    return { success: true, action: result.action, readyMealId: result.readyMealId };
  }

  if (!sql) {
    return {
      success: true,
      action: result.action,
      readyMealId: result.readyMealId,
      newMealId: result.newReadyMeal ? `local-ready-${Date.now()}` : undefined,
    };
  }

  try {
    if (result.action === "uncheck_ready" && result.readyMealId) {
      const updated = await updateDbSupplyAvailability(result.readyMealId, false, account);
      return { success: updated.success, action: "uncheck_ready", readyMealId: result.readyMealId };
    }

    if (result.action === "create_ready" && result.newReadyMeal) {
      const addRes = await addDbSupply(
        {
          id: decision.newReadyMealId,
          kind: "ready_meal",
          name: result.newReadyMeal.name,
          mealTypes: [result.newReadyMeal.mealType],
          available: true,
        },
        account
      );

      return { success: addRes.success, action: "create_ready", newMealId: addRes.id };
    }

    return { success: true, action: result.action };
  } catch (error) {
    console.error("Failed to process leftovers in Postgres:", error);
    throw error;
  }
}
