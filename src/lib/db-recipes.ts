import { randomUUID } from "node:crypto";
import { getSql } from "./db";
import { ensureSchema } from "./db-schema";
import { Account } from "./owner-authorization";
import { CreateSavedRecipeInput, MealType, SavedRecipe, UpdateSavedRecipeInput } from "./types";

type Sql = NonNullable<ReturnType<typeof getSql>>;

/** Looks up ingredient names by id, within the account's own pantry only. */
async function lookupOwnIngredientNames(sql: Sql, ids: string[], account: Account): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const rows = await sql`
    SELECT id, name FROM pantry_ingredients
    WHERE id = ANY(${ids}::text[]) AND user_id = ${account.userId};
  `;
  return new Map(rows.map((r) => [r.id as string, r.name as string]));
}

/**
 * Fetches the account's saved recipes, newest first.
 */
export async function fetchDbSavedRecipes(account: Account): Promise<SavedRecipe[]> {
  const sql = getSql();
  if (!sql) return [];

  try {
    await ensureSchema();

    const rows = await sql`
      SELECT
        id,
        owner,
        name,
        meal_types,
        main_ingredient_id,
        main_ingredient_name,
        protein_ids,
        protein_names,
        supplementary_ids,
        supplementary_names,
        source_url,
        created_at
      FROM saved_recipes
      WHERE user_id = ${account.userId}
      ORDER BY created_at DESC;
    `;

    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      mealTypes: (r.meal_types || []) as MealType[],
      owner: r.owner,
      mainIngredientId: r.main_ingredient_id || undefined,
      mainIngredientName: r.main_ingredient_name || undefined,
      proteinId: r.protein_ids?.[0] || undefined,
      proteinIds: r.protein_ids || [],
      proteinName: r.protein_names?.[0] || undefined,
      proteinNames: r.protein_names || [],
      supplementaryId: r.supplementary_ids?.[0] || undefined,
      supplementaryIds: r.supplementary_ids || [],
      supplementaryName: r.supplementary_names?.[0] || undefined,
      supplementaryNames: r.supplementary_names || [],
      sourceUrl: r.source_url || undefined,
      createdAt: r.created_at ? new Date(r.created_at).toISOString() : undefined,
    }));
  } catch (error) {
    console.error("Error fetching saved recipes from Postgres:", error);
    return [];
  }
}

/**
 * Creates a saved recipe for the account.
 */
export async function createDbSavedRecipe(
  input: CreateSavedRecipeInput,
  account: Account
): Promise<{ success: boolean; recipe?: SavedRecipe }> {
  const sql = getSql();
  const owner = account.ownerName;
  const id = `recipe-${randomUUID()}`;
  const now = new Date().toISOString();

  const proteinIds = (input.proteinIds && input.proteinIds.length > 0)
    ? input.proteinIds
    : (input.proteinId ? [input.proteinId] : []);

  const supplementaryIds = (input.supplementaryIds && input.supplementaryIds.length > 0)
    ? input.supplementaryIds
    : (input.supplementaryId ? [input.supplementaryId] : []);

  if (!sql) {
    const fallbackRecipe: SavedRecipe = {
      id,
      name: input.name,
      mealTypes: input.mealTypes,
      owner,
      mainIngredientId: input.mainIngredientId,
      proteinIds,
      supplementaryIds,
      sourceUrl: input.sourceUrl,
      createdAt: now,
    };
    return { success: true, recipe: fallbackRecipe };
  }

  try {
    await ensureSchema();

    // Ingredient names are cached on the recipe for display.
    let mainName: string | null = input.mainIngredientName || null;
    let proteinNames: string[] = input.proteinNames || [];
    let suppNames: string[] = input.supplementaryNames || [];

    if (!mainName && input.mainIngredientId) {
      const names = await lookupOwnIngredientNames(sql, [input.mainIngredientId], account);
      mainName = names.get(input.mainIngredientId) || null;
    }

    if (proteinIds.length > 0 && proteinNames.length !== proteinIds.length) {
      const names = await lookupOwnIngredientNames(sql, proteinIds, account);
      proteinNames = proteinIds.map((pid) => names.get(pid) || "");
    }

    if (supplementaryIds.length > 0 && suppNames.length !== supplementaryIds.length) {
      const names = await lookupOwnIngredientNames(sql, supplementaryIds, account);
      suppNames = supplementaryIds.map((sid) => names.get(sid) || "");
    }

    await sql`
      INSERT INTO saved_recipes (
        id,
        user_id,
        owner,
        name,
        meal_types,
        main_ingredient_id,
        main_ingredient_name,
        protein_ids,
        protein_names,
        supplementary_ids,
        supplementary_names,
        source_url,
        created_at
      )
      VALUES (
        ${id},
        ${account.userId},
        ${owner},
        ${input.name.trim()},
        ${input.mealTypes || []}::text[],
        ${input.mainIngredientId || null},
        ${mainName},
        ${proteinIds}::text[],
        ${proteinNames}::text[],
        ${supplementaryIds}::text[],
        ${suppNames}::text[],
        ${input.sourceUrl || null},
        NOW()
      );
    `;

    const newRecipe: SavedRecipe = {
      id,
      name: input.name.trim(),
      mealTypes: input.mealTypes,
      owner,
      mainIngredientId: input.mainIngredientId,
      mainIngredientName: mainName || undefined,
      proteinId: proteinIds[0],
      proteinIds,
      proteinName: proteinNames[0],
      proteinNames,
      supplementaryId: supplementaryIds[0],
      supplementaryIds,
      supplementaryName: suppNames[0],
      supplementaryNames: suppNames,
      sourceUrl: input.sourceUrl,
      createdAt: now,
    };

    return { success: true, recipe: newRecipe };
  } catch (error) {
    console.error("Error creating saved recipe in Postgres:", error);
    return { success: false };
  }
}

/**
 * Updates one of the account's saved recipes.
 */
export async function updateDbSavedRecipe(
  id: string,
  input: UpdateSavedRecipeInput,
  account: Account
): Promise<{ success: boolean; recipe?: SavedRecipe }> {
  const sql = getSql();

  if (!sql) {
    return { success: true };
  }

  try {
    await ensureSchema();

    const currentRows = await sql`
      SELECT * FROM saved_recipes
      WHERE id = ${id} AND user_id = ${account.userId}
      LIMIT 1;
    `;
    if (currentRows.length === 0) return { success: false };
    const current = currentRows[0];

    const newName: string = input.name !== undefined ? input.name.trim() : current.name;
    const newMealTypes: MealType[] = input.mealTypes !== undefined ? input.mealTypes : current.meal_types;
    const newMainId: string | null = input.mainIngredientId !== undefined ? input.mainIngredientId : current.main_ingredient_id;
    const newProteinIds: string[] = input.proteinIds !== undefined ? input.proteinIds : (input.proteinId ? [input.proteinId] : current.protein_ids || []);
    const newSuppIds: string[] = input.supplementaryIds !== undefined ? input.supplementaryIds : (input.supplementaryId ? [input.supplementaryId] : current.supplementary_ids || []);
    const newSourceUrl: string | null = input.sourceUrl !== undefined ? input.sourceUrl : current.source_url;

    let mainName: string | null = input.mainIngredientName || current.main_ingredient_name;
    if (!mainName && newMainId) {
      const names = await lookupOwnIngredientNames(sql, [newMainId], account);
      mainName = names.get(newMainId) || null;
    }

    let proteinNames: string[] = input.proteinNames || current.protein_names || [];
    if (newProteinIds.length > 0 && proteinNames.length !== newProteinIds.length) {
      const names = await lookupOwnIngredientNames(sql, newProteinIds, account);
      proteinNames = newProteinIds.map((pid) => names.get(pid) || "");
    } else if (newProteinIds.length === 0) {
      proteinNames = [];
    }

    let suppNames: string[] = input.supplementaryNames || current.supplementary_names || [];
    if (newSuppIds.length > 0 && suppNames.length !== newSuppIds.length) {
      const names = await lookupOwnIngredientNames(sql, newSuppIds, account);
      suppNames = newSuppIds.map((sid) => names.get(sid) || "");
    } else if (newSuppIds.length === 0) {
      suppNames = [];
    }

    await sql`
      UPDATE saved_recipes
      SET
        name = ${newName},
        meal_types = ${newMealTypes}::text[],
        main_ingredient_id = ${newMainId || null},
        main_ingredient_name = ${mainName || null},
        protein_ids = ${newProteinIds}::text[],
        protein_names = ${proteinNames}::text[],
        supplementary_ids = ${newSuppIds}::text[],
        supplementary_names = ${suppNames}::text[],
        source_url = ${newSourceUrl || null}
      WHERE id = ${id} AND user_id = ${account.userId};
    `;

    const updatedRecipe: SavedRecipe = {
      id,
      name: newName,
      mealTypes: newMealTypes,
      owner: account.ownerName,
      mainIngredientId: newMainId || undefined,
      mainIngredientName: mainName || undefined,
      proteinId: newProteinIds[0] || undefined,
      proteinIds: newProteinIds,
      proteinName: proteinNames[0] || undefined,
      proteinNames,
      supplementaryId: newSuppIds[0] || undefined,
      supplementaryIds: newSuppIds,
      supplementaryName: suppNames[0] || undefined,
      supplementaryNames: suppNames,
      sourceUrl: newSourceUrl || undefined,
      createdAt: current.created_at ? new Date(current.created_at).toISOString() : undefined,
    };

    return { success: true, recipe: updatedRecipe };
  } catch (error) {
    console.error("Error updating saved recipe in Postgres:", error);
    return { success: false };
  }
}

/**
 * Deletes one of the account's saved recipes.
 */
export async function deleteDbSavedRecipe(
  id: string,
  account: Account
): Promise<{ success: boolean }> {
  const sql = getSql();
  if (!sql) return { success: true };

  try {
    await ensureSchema();

    await sql`
      DELETE FROM saved_recipes
      WHERE id = ${id} AND user_id = ${account.userId};
    `;

    return { success: true };
  } catch (error) {
    console.error("Error deleting saved recipe in Postgres:", error);
    return { success: false };
  }
}
