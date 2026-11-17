import { describe, expect, it } from "vitest";
import {
  findMatchingSavedRecipe,
  normalizeFoodName,
  suggestNutrientAwareCombo,
} from "../lib/nutrient-curation";
import { Ingredient, SavedRecipe } from "../lib/types";

describe("Saved Recipes (Database 6 & Personal Suggestion Scoring)", () => {
  const stock: Ingredient[] = [
    { id: "ing-rice", name: "Basmati Rice", role: "Main", mealTypes: ["Lunch", "Dinner"], owner: "Esther", available: true },
    { id: "ing-chicken", name: "Grilled Chicken Breast", role: "Protein", mealTypes: ["Lunch", "Dinner"], owner: "Esther", available: true },
    { id: "ing-beef", name: "Stewed Beef", role: "Protein", mealTypes: ["Lunch", "Dinner"], owner: "Esther", available: true },
    { id: "ing-dodo", name: "Fried Sweet Plantains (Dodo)", role: "Supplementary", mealTypes: ["Lunch", "Dinner"], owner: "Esther", available: true },
    { id: "ing-coleslaw", name: "Creamy Coleslaw", role: "Supplementary", mealTypes: ["Lunch", "Dinner"], owner: "Esther", available: true },
    { id: "ing-yam", name: "Yam (Tuber / Raw Slices)", role: "Main", mealTypes: ["Breakfast", "Lunch"], owner: "Esther", available: true },
    { id: "ing-eggs", name: "Fresh Eggs", role: "Protein", mealTypes: ["Breakfast", "Lunch"], owner: "Esther", available: false }, // out of stock!
  ];

  const rice = stock.find((i) => i.id === "ing-rice")!;
  const chicken = stock.find((i) => i.id === "ing-chicken")!;
  const beef = stock.find((i) => i.id === "ing-beef")!;
  const dodo = stock.find((i) => i.id === "ing-dodo")!;
  const coleslaw = stock.find((i) => i.id === "ing-coleslaw")!;
  const yam = stock.find((i) => i.id === "ing-yam")!;
  const eggs = stock.find((i) => i.id === "ing-eggs")!;

  describe("findMatchingSavedRecipe", () => {
    const estherRecipe: SavedRecipe = {
      id: "recipe-1",
      name: "Mama's Special Sunday Rice",
      mealTypes: ["Lunch", "Dinner"],
      mainIngredientId: "ing-rice",
      mainIngredientName: "Basmati Rice",
      proteinId: "ing-chicken",
      proteinName: "Grilled Chicken Breast",
      supplementaryId: "ing-dodo",
      supplementaryName: "Fried Sweet Plantains (Dodo)",
      owner: "Esther",
    };

    it("matches when candidate ingredients correspond and all are in stock", () => {
      const match = findMatchingSavedRecipe(rice, chicken, dodo, [estherRecipe], stock);
      expect(match).toBeDefined();
      expect(match?.name).toBe("Mama's Special Sunday Rice");
    });

    it("does NOT match if a required ingredient is out of stock", () => {
      const yamEggRecipe: SavedRecipe = {
        id: "recipe-2",
        name: "Classic Yam & Egg Sauce",
        mealTypes: ["Breakfast"],
        mainIngredientId: "ing-yam",
        mainIngredientName: "Yam (Tuber / Raw Slices)",
        proteinId: "ing-eggs",
        proteinName: "Fresh Eggs",
        owner: "Esther",
      };

      // eggs are available: false in stock
      const match = findMatchingSavedRecipe(yam, eggs, undefined, [yamEggRecipe], stock);
      expect(match).toBeUndefined();
    });

    it("matches multi-protein/side recipe when candidate is one of the proteins and all recipe items are in stock", () => {
      const feastRecipe: SavedRecipe = {
        id: "recipe-3",
        name: "Mama's Feast Rice",
        mealTypes: ["Lunch", "Dinner"],
        mainIngredientId: "ing-rice",
        mainIngredientName: "Basmati Rice",
        proteinIds: ["ing-chicken", "ing-beef"],
        proteinNames: ["Grilled Chicken Breast", "Stewed Beef"],
        supplementaryIds: ["ing-dodo", "ing-coleslaw"],
        supplementaryNames: ["Fried Sweet Plantains (Dodo)", "Creamy Coleslaw"],
        owner: "Esther",
      };

      // Both chicken and beef, and both dodo and coleslaw are in stock!
      const match = findMatchingSavedRecipe(rice, chicken, dodo, [feastRecipe], stock);
      expect(match).toBeDefined();
      expect(match?.name).toBe("Mama's Feast Rice");
    });

    it("does NOT match multi-protein recipe if any of the required proteins is out of stock", () => {
      const feastRecipe: SavedRecipe = {
        id: "recipe-4",
        name: "Mama's Feast Rice with Eggs",
        mealTypes: ["Lunch", "Dinner"],
        mainIngredientId: "ing-rice",
        proteinIds: ["ing-chicken", "ing-eggs"], // eggs are out of stock!
        owner: "Esther",
      };

      const match = findMatchingSavedRecipe(rice, chicken, undefined, [feastRecipe], stock);
      expect(match).toBeUndefined();
    });
  });

  describe("Plugging into Suggestion Engine Scoring", () => {
    const estherRecipe: SavedRecipe = {
      id: "recipe-1",
      name: "Mama's Special Sunday Rice",
      mealTypes: ["Lunch", "Dinner"],
      mainIngredientId: "ing-rice",
      mainIngredientName: "Basmati Rice",
      proteinId: "ing-chicken",
      proteinName: "Grilled Chicken Breast",
      supplementaryId: "ing-dodo",
      supplementaryName: "Fried Sweet Plantains (Dodo)",
      owner: "Esther",
    };

    it("awards strong personal affinity bonus and adopts saved recipe title when full match exists", () => {
      const result = suggestNutrientAwareCombo({
        availableMains: [rice],
        allIngredients: stock,
        mealType: "Lunch",
        savedRecipes: [estherRecipe],
      });

      expect(result).not.toBeNull();
      expect(result?.main.id).toBe("ing-rice");
      expect(result?.protein?.id).toBe("ing-chicken");
      expect(result?.supplementary?.id).toBe("ing-dodo");
      // The curated title must be the personal recipe name!
      expect(result?.pairings.dishName).toBe("Mama's Special Sunday Rice");
    });

    it("isolates saved recipes by owner: Esther's recipe does not affect Oluranti", () => {
      // Oluranti's suggestions must NOT use Esther's saved recipe title
      const result = suggestNutrientAwareCombo({
        availableMains: [rice],
        allIngredients: stock.map((s) => ({ ...s, owner: "Oluranti" })),
        mealType: "Lunch",
        savedRecipes: [estherRecipe], // belongs to Esther
      });

      expect(result).not.toBeNull();
      expect(result?.pairings.dishName).not.toBe("Mama's Special Sunday Rice");
    });
  });

  describe("Dual In-Stock Matching & Ingredient Disambiguation", () => {
    const estherRecipe: SavedRecipe = {
      id: "recipe-1",
      name: "Mama's Special Sunday Rice",
      mealTypes: ["Lunch", "Dinner"],
      mainIngredientId: "ing-rice",
      mainIngredientName: "Basmati Rice",
      proteinId: "ing-chicken",
      proteinName: "Grilled Chicken Breast",
      supplementaryId: "ing-dodo",
      supplementaryName: "Fried Sweet Plantains (Dodo)",
      owner: "Esther",
    };

    it("recognizes in-stock ingredient even if re-added with a new ID (normalized name matching)", () => {
      const readdedStock: Ingredient[] = [
        { id: "ing-rice-brand-new", name: "Basmati Rice", role: "Main", mealTypes: ["Lunch", "Dinner"], owner: "Esther", available: true },
        { id: "ing-chicken-brand-new", name: "Grilled Chicken Breast", role: "Protein", mealTypes: ["Lunch", "Dinner"], owner: "Esther", available: true },
        { id: "ing-dodo-brand-new", name: "Fried Sweet Plantains (Dodo)", role: "Supplementary", mealTypes: ["Lunch", "Dinner"], owner: "Esther", available: true },
      ];

      const newRice = readdedStock[0];
      const newChicken = readdedStock[1];
      const newDodo = readdedStock[2];

      // estherRecipe points to old IDs "ing-rice", "ing-chicken", "ing-dodo", but new items match by normalized name!
      const match = findMatchingSavedRecipe(newRice, newChicken, newDodo, [estherRecipe], readdedStock);
      expect(match).toBeDefined();
      expect(match?.name).toBe("Mama's Special Sunday Rice");
    });

    it("accurately identifies missing ingredients by name and does not scramble items (Banana vs Baking Powder test)", () => {
      const bananaPancakeRecipe: SavedRecipe = {
        id: "recipe-pancake",
        name: "Banana Pancakes",
        mealTypes: ["Breakfast"],
        mainIngredientId: "ing-flour",
        mainIngredientName: "All-Purpose Flour",
        supplementaryIds: ["ing-banana", "ing-baking-powder"],
        supplementaryNames: ["Banana", "Baking Powder"],
        owner: "Esther",
      };

      const pantryItems: Ingredient[] = [
        { id: "ing-flour", name: "All-Purpose Flour", role: "Main", mealTypes: ["Breakfast"], owner: "Esther", available: true },
        { id: "ing-banana", name: "Banana", role: "Supplementary", mealTypes: ["Breakfast"], owner: "Esther", available: false }, // Banana out of stock!
        { id: "ing-baking-powder", name: "Baking Powder", role: "Supplementary", mealTypes: ["Breakfast"], owner: "Esther", available: true }, // in stock!
      ];

      // Simulate SavedRecipesModal stock matching logic
      const idMap = new Map<string, boolean>();
      const nameMap = new Map<string, boolean>();
      pantryItems.forEach((i) => {
        idMap.set(i.id, i.available);
        nameMap.set(normalizeFoodName(i.name), i.available);
      });

      const isItemInStock = (id?: string, name?: string) => {
        if (id && idMap.has(id)) return idMap.get(id)!;
        if (name && nameMap.has(normalizeFoodName(name))) return nameMap.get(normalizeFoodName(name))!;
        return false;
      };

      const getDisplayName = (id?: string, fallbackName?: string) => {
        if (id) {
          const found = pantryItems.find((i) => i.id === id);
          if (found?.name) return found.name;
        }
        return fallbackName || "Ingredient";
      };

      const missing: string[] = [];
      bananaPancakeRecipe.supplementaryIds?.forEach((sid, idx) => {
        const sName = bananaPancakeRecipe.supplementaryNames?.[idx];
        if (!isItemInStock(sid, sName)) {
          missing.push(getDisplayName(sid, sName));
        }
      });

      expect(missing).toEqual(["Banana"]);
      expect(missing).not.toContain("Baking Powder");
    });
  });
});
