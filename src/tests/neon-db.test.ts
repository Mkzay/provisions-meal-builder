import { describe, expect, it } from "vitest";
import { initDatabaseSchema } from "../lib/db-schema";
import {
  addDbSupply,
  deleteDbSupply,
  fetchDbCatalogue,
  handleDbLeftoverDecision,
  seedStarterPantryForOwner,
  updateDbSupplyAvailability,
} from "../lib/db-supplies";
import {
  addDbWeightLogEntry,
  deleteDbWeightLogEntry,
  fetchDbMealProfile,
  fetchDbWeightLogs,
  saveDbMealProfile,
} from "../lib/db-profile";
import {
  createDbSavedRecipe,
  deleteDbSavedRecipe,
  fetchDbSavedRecipes,
} from "../lib/db-recipes";
import {
  fetchDbOwnerMealRatings,
  logDbMeal,
  updateDbMealRating,
} from "../lib/db-meal-log";
import { LeftoverDecision, MealLogEntry } from "../lib/types";

const account = { userId: 1, ownerName: "test_owner_neon" };

// Runs with no database URL, so this covers the no-connection fallbacks only.
// The SQL itself is covered by the migration check described in docs/AUDIT.md.
describe("Database layer without a connection", () => {
  describe("Schema Initialization", () => {
    it("runs initDatabaseSchema without error", async () => {
      await expect(initDatabaseSchema()).resolves.not.toThrow();
    });
  });

  describe("Pantry & Supplies (Catalogue)", () => {
    it("fetches catalogue with fallback or live database items (never seeds ready meals)", async () => {
      const catalogue = await fetchDbCatalogue(account);
      expect(catalogue).toBeDefined();
      expect(Array.isArray(catalogue.ingredients)).toBe(true);
      expect(Array.isArray(catalogue.readyMeals)).toBe(true);
      expect(catalogue.readyMeals).toHaveLength(0);
    });

    it("seeds starter ingredients only when explicitly requested (Option B)", async () => {
      await seedStarterPantryForOwner(account);
      const catalogue = await fetchDbCatalogue(account);
      expect(catalogue).toBeDefined();
      expect(catalogue.readyMeals).toHaveLength(0);
    });

    it("adds a new ingredient supply", async () => {
      const res = await addDbSupply({
        kind: "ingredient",
        name: "Test Cassava Flakes",
        role: "Main",
        mealTypes: ["Lunch", "Dinner"],
        available: true,
      }, account);
      expect(res.success).toBe(true);
      expect(res.id).toBeTruthy();
    });

    it("toggles supply availability", async () => {
      const res = await updateDbSupplyAvailability("test-item-123", false, account);
      expect(res.success).toBe(true);
    });

    it("deletes a supply", async () => {
      const res = await deleteDbSupply("test-item-123", account);
      expect(res.success).toBe(true);
    });

    it("handles leftover decision smoothly", async () => {
      const decision: LeftoverDecision = {
        hadLeftovers: true,
        source: "Built",
        mealType: "Dinner",
        mainIngredient: "Rice",
        protein: "Chicken",
        owner: "test_owner_neon",
      };
      const res = await handleDbLeftoverDecision(decision, account);
      expect(res.success).toBe(true);
      expect(res.action).toBe("create_ready");
    });
  });

  describe("Meal Profile & Weight History", () => {
    it("saves and retrieves a meal profile", async () => {
      const saveRes = await saveDbMealProfile({
        goal: "Gain weight",
        height: 175,
        weight: 70,
        nutrientPriorities: ["High Protein", "High Fiber"],
        mealsPerDay: 4,
      }, account);
      expect(saveRes.success).toBe(true);
      expect(saveRes.profile.goal).toBe("Gain weight");
      expect(saveRes.profile.owner).toBe("test_owner_neon");

      const fetched = await fetchDbMealProfile(account);
      if (fetched) {
        expect(fetched.goal).toBe("Gain weight");
        expect(fetched.mealsPerDay).toBe(4);
      }
    });

    it("records and fetches weight logs", async () => {
      const logRes = await addDbWeightLogEntry(account, 70.5, "2026-09-13");
      expect(logRes.success).toBe(true);
      expect(logRes.entry?.weight).toBe(70.5);

      const logs = await fetchDbWeightLogs(account);
      expect(Array.isArray(logs)).toBe(true);
    });

    it("deletes a weight log entry safely", async () => {
      const delRes = await deleteDbWeightLogEntry("99999", account);
      expect(delRes.success).toBe(true);
    });
  });

  describe("Saved Custom Recipes", () => {
    it("creates, fetches, and deletes saved recipes", async () => {
      const createRes = await createDbSavedRecipe({
        owner: "test_recipe_owner",
        name: "Test Jollof Special",
        mealTypes: ["Dinner"],
        mainIngredientId: "ing-rice-1",
        proteinIds: ["ing-chicken-1"],
        supplementaryIds: ["ing-dodo-1"],
      }, account);
      expect(createRes.success).toBe(true);
      expect(createRes.recipe?.name).toBe("Test Jollof Special");

      const list = await fetchDbSavedRecipes(account);
      expect(Array.isArray(list)).toBe(true);

      const delRes = await deleteDbSavedRecipe(createRes.recipe?.id || "recipe-1", account);
      expect(delRes.success).toBe(true);
    });
  });

  describe("Meal Logging & Ratings", () => {
    it("logs a built meal and updates rating", async () => {
      const entry: MealLogEntry = {
        owner: "test_log_owner",
        mealType: "Lunch",
        source: "Built",
        mainIngredient: "Basmati Rice",
        protein: "Grilled Chicken",
        supplementary: "Fried Dodo",
        date: "2026-09-13",
        hadLeftovers: false,
        rating: "Liked",
      };

      const logRes = await logDbMeal(entry, account);
      expect(logRes.success).toBe(true);
      expect(logRes.id).toBeTruthy();

      if (logRes.id) {
        const rateRes = await updateDbMealRating(logRes.id, "Liked", account);
        expect(rateRes.success).toBe(true);
      }

      const ratings = await fetchDbOwnerMealRatings(account);
      expect(Array.isArray(ratings)).toBe(true);
    });
  });
});
