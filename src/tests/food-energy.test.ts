import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseCaloriesText } from "@/components/CaloriesField";
import { parseClientItemId, parseLeftoverDecision, parseSupplyCreate, parseSupplyUpdate } from "@/lib/api-validation";
import { nextEnergy } from "@/lib/db-supplies";
import {
  cleanFoodQuery,
  clearFoodEnergyCache,
  kcalFromFood,
  parseFoodSearch,
  searchFoodEnergy,
} from "@/lib/food-energy";
import { newItemId } from "@/lib/offline-storage";

const rice = {
  fdcId: 169756,
  description: "Rice, white, long-grain, regular, enriched, cooked",
  foodNutrients: [
    { nutrientId: 1062, nutrientNumber: "268", unitName: "kJ", value: 544 },
    { nutrientId: 1008, nutrientNumber: "208", unitName: "KCAL", value: 130 },
  ],
};

describe("calories from USDA FoodData Central", () => {
  it("reads kcal, then Atwater energy, then converts kJ", () => {
    expect(kcalFromFood(rice)).toBe(130);
    expect(kcalFromFood({ foodNutrients: [{ nutrientId: 2047, unitName: "KCAL", value: 98.44 }] })).toBe(98.4);
    expect(kcalFromFood({ foodNutrients: [{ nutrientId: 1062, unitName: "kJ", value: 418.4 }] })).toBe(100);
    expect(kcalFromFood({ foodNutrients: [{ nutrientId: 1003, unitName: "G", value: 20 }] })).toBeUndefined();
  });

  it("keeps matches with energy, drops repeats, and labels the source", () => {
    const matches = parseFoodSearch({
      foods: [rice, { ...rice, fdcId: 2 }, { fdcId: 3, description: "Water", foodNutrients: [] }],
    });
    expect(matches).toEqual([
      {
        fdcId: 169756,
        description: rice.description,
        kcalPer100g: 130,
        source: `USDA FoodData Central: ${rice.description}`,
      },
    ]);
    expect(parseFoodSearch(null)).toEqual([]);
    expect(parseFoodSearch({ foods: "nope" })).toEqual([]);
  });

  it("cleans the search text and refuses too-short searches", () => {
    expect(cleanFoodQuery("  white   rice<script> ")).toBe("white rice script");
    expect(cleanFoodQuery("a")).toBeUndefined();
    expect(cleanFoodQuery(null)).toBeUndefined();
    expect(cleanFoodQuery("x".repeat(200))?.length).toBe(80);
  });

  describe("searchFoodEnergy", () => {
    beforeEach(() => clearFoodEnergyCache());
    afterEach(() => vi.unstubAllEnvs());

    it("sends the key in a header, searches generic foods only, and caches the answer", async () => {
      const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ foods: [rice] }), { status: 200 }));
      const first = await searchFoodEnergy("rice", { apiKey: "k", fetchImpl: fetchImpl as unknown as typeof fetch });
      const second = await searchFoodEnergy("Rice", { apiKey: "k", fetchImpl: fetchImpl as unknown as typeof fetch });
      expect(first).toEqual(second);
      expect(fetchImpl).toHaveBeenCalledTimes(1);
      const [url, init] = fetchImpl.mock.calls[0] as unknown as [URL, RequestInit];
      expect(url.searchParams.get("dataType")).toBe("Foundation,SR Legacy");
      expect(url.searchParams.has("api_key")).toBe(false);
      expect((init.headers as Record<string, string>)["X-Api-Key"]).toBe("k");
    });

    it("says when it is not set up, and when the database fails", async () => {
      vi.stubEnv("NODE_ENV", "production");
      vi.stubEnv("FDC_API_KEY", "");
      expect(await searchFoodEnergy("rice", { apiKey: undefined })).toEqual({ ok: false, reason: "not_configured" });

      const down = vi.fn(async () => new Response("", { status: 503 }));
      expect(await searchFoodEnergy("beans", { apiKey: "k", fetchImpl: down as unknown as typeof fetch })).toEqual({
        ok: false,
        reason: "unavailable",
      });
      const offline = vi.fn(async () => {
        throw new TypeError("fetch failed");
      });
      expect(await searchFoodEnergy("yam", { apiKey: "k", fetchImpl: offline as unknown as typeof fetch })).toEqual({
        ok: false,
        reason: "unavailable",
      });
    });
  });
});

describe("calories on kitchen items", () => {
  it("accepts a number from 0 to 950, null to clear, and a source", () => {
    const ok = parseSupplyUpdate({ id: "ing-1", kcalPer100g: 130.04, kcalSource: "USDA FoodData Central: Rice" });
    expect(ok).toEqual({
      ok: true,
      value: expect.objectContaining({ kcalPer100g: 130, kcalSource: "USDA FoodData Central: Rice" }),
    });
    expect(parseSupplyUpdate({ id: "ing-1", kcalPer100g: null, kcalSource: null })).toEqual({
      ok: true,
      value: expect.objectContaining({ kcalPer100g: null, kcalSource: null }),
    });
    for (const bad of [-1, 951, "130", Number.NaN]) {
      expect(parseSupplyUpdate({ id: "ing-1", kcalPer100g: bad }).ok, String(bad)).toBe(false);
    }
  });

  it("keeps the source with the number, and clears both together", () => {
    const cur = { kcal_per_100g: "130", kcal_source: "USDA FoodData Central: Rice" };
    expect(nextEnergy(cur, {})).toEqual({ kcal: 130, source: "USDA FoodData Central: Rice" });
    expect(nextEnergy(cur, { kcalPer100g: 150 })).toEqual({ kcal: 150, source: "Entered by you" });
    expect(nextEnergy(cur, { kcalPer100g: null })).toEqual({ kcal: null, source: null });
    expect(nextEnergy({ kcal_per_100g: null }, { kcalSource: "x" })).toEqual({ kcal: null, source: null });
  });

  it("reads the calories box the way people type it", () => {
    expect(parseCaloriesText("")).toBeNull();
    expect(parseCaloriesText(" 130 ")).toBe(130);
    expect(parseCaloriesText("97,5")).toBe(97.5);
    expect(parseCaloriesText("abc")).toBeUndefined();
    expect(parseCaloriesText("2000")).toBeUndefined();
  });
});

describe("ids made on the device", () => {
  it("are accepted by the server for their own kind only", () => {
    const ing = newItemId("ingredient");
    const ready = newItemId("ready_meal");
    expect(parseClientItemId(ing, "ingredient")).toBe(ing);
    expect(parseClientItemId(ready, "ready_meal")).toBe(ready);
    expect(parseClientItemId(ing, "ready_meal")).toBeUndefined();
    expect(parseClientItemId("ing-'; DROP TABLE x", "ingredient")).toBeUndefined();
    expect(parseClientItemId("ing-short", "ingredient")).toBeUndefined();
  });

  it("travel with a new item and a leftover, and a bad one is refused", () => {
    const id = newItemId("ingredient");
    const created = parseSupplyCreate({ id, kind: "ingredient", name: "Rice" }, "Sam");
    expect(created.ok && created.value.id).toBe(id);
    expect(parseSupplyCreate({ id: "../x", kind: "ingredient", name: "Rice" }, "Sam").ok).toBe(false);

    const readyId = newItemId("ready_meal");
    const leftover = parseLeftoverDecision(
      { hadLeftovers: true, source: "Built", mealType: "Dinner", newReadyMealId: readyId },
      "Sam"
    );
    expect(leftover.ok && leftover.value.newReadyMealId).toBe(readyId);
  });
});
