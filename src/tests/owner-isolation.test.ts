import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

/**
 * Owner isolation at the API boundary.
 *
 * Account A is signed in. Every request below tries to reach account B's data by
 * putting B's name in the query string or the JSON body. The database layer is
 * mocked, so each test asserts the one thing that matters: the owner handed to
 * the database is always A's account (user id 1), taken from the session.
 */
const A = "Account A";
const B = "Account B";
const ACCOUNT_A = { userId: 1, ownerName: A };
const B_USER_ID = 2;

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  supplies: {
    fetchDbCatalogue: vi.fn(),
    seedStarterPantryForOwner: vi.fn(),
    addDbSupply: vi.fn(),
    updateDbSupply: vi.fn(),
    updateDbSupplyAvailability: vi.fn(),
    deleteDbSupply: vi.fn(),
    handleDbLeftoverDecision: vi.fn(),
  },
  mealLog: {
    logDbMeal: vi.fn(),
    updateDbMealRating: vi.fn(),
    fetchDbOwnerMealRatings: vi.fn(),
  },
  profile: {
    fetchDbMealProfile: vi.fn(),
    saveDbMealProfile: vi.fn(),
    fetchDbWeightLogs: vi.fn(),
    addDbWeightLogEntry: vi.fn(),
    deleteDbWeightLogEntry: vi.fn(),
  },
  recipes: {
    fetchDbSavedRecipes: vi.fn(),
    createDbSavedRecipe: vi.fn(),
    updateDbSavedRecipe: vi.fn(),
    deleteDbSavedRecipe: vi.fn(),
  },
  ai: {
    fetchCompanionNote: vi.fn(),
    getDefaultFallbackNote: vi.fn(() => "fallback note"),
  },
}));

vi.mock("@/auth", () => ({ auth: mocks.auth }));
vi.mock("@/lib/db-supplies", () => mocks.supplies);
vi.mock("@/lib/db-meal-log", () => mocks.mealLog);
vi.mock("@/lib/db-profile", () => mocks.profile);
vi.mock("@/lib/db-recipes", () => mocks.recipes);
vi.mock("@/lib/openrouter", () => mocks.ai);

import * as catalogueRoute from "@/app/api/notion/catalogue/route";
import * as companionRoute from "@/app/api/companion/route";
import * as leftoversRoute from "@/app/api/notion/leftovers/route";
import * as logRoute from "@/app/api/notion/log/route";
import * as profileRoute from "@/app/api/notion/profile/route";
import * as progressRoute from "@/app/api/notion/progress-log/route";
import * as recipesRoute from "@/app/api/notion/recipes/route";
import * as suppliesRoute from "@/app/api/notion/supplies/route";

function request(path: string, method = "GET", body?: unknown): NextRequest {
  return new NextRequest(`http://localhost${path}`, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function signInAs(ownerName: string | null, id: string | undefined = "1") {
  mocks.auth.mockResolvedValue(ownerName ? { user: { id, ownerName, name: ownerName } } : null);
}

/** Every string that reached the mocked database layer, at any depth. */
function everythingPassedToDb(): string {
  const groups = [mocks.supplies, mocks.mealLog, mocks.profile, mocks.recipes];
  const calls = groups.flatMap((group) => Object.values(group).flatMap((fn) => fn.mock.calls));
  return JSON.stringify(calls);
}

beforeEach(() => {
  vi.clearAllMocks();
  signInAs(A);
  mocks.supplies.fetchDbCatalogue.mockResolvedValue({ ingredients: [], readyMeals: [], lastSynced: "" });
  mocks.supplies.addDbSupply.mockResolvedValue({ success: true, id: "ing-1" });
  mocks.supplies.updateDbSupply.mockResolvedValue({ success: true });
  mocks.supplies.updateDbSupplyAvailability.mockResolvedValue({ success: true });
  mocks.supplies.deleteDbSupply.mockResolvedValue({ success: true });
  mocks.supplies.handleDbLeftoverDecision.mockResolvedValue({ success: true, action: "none" });
  mocks.mealLog.logDbMeal.mockResolvedValue({ success: true, id: "1" });
  mocks.mealLog.updateDbMealRating.mockResolvedValue({ success: true });
  mocks.mealLog.fetchDbOwnerMealRatings.mockResolvedValue([]);
  mocks.profile.fetchDbMealProfile.mockResolvedValue(null);
  mocks.profile.saveDbMealProfile.mockResolvedValue({ success: true, profile: {} });
  mocks.profile.fetchDbWeightLogs.mockResolvedValue([]);
  mocks.profile.addDbWeightLogEntry.mockResolvedValue({ success: true });
  mocks.profile.deleteDbWeightLogEntry.mockResolvedValue({ success: true });
  mocks.recipes.fetchDbSavedRecipes.mockResolvedValue([]);
  mocks.recipes.createDbSavedRecipe.mockResolvedValue({ success: true });
  mocks.recipes.updateDbSavedRecipe.mockResolvedValue({ success: true });
  mocks.recipes.deleteDbSavedRecipe.mockResolvedValue({ success: true });
  mocks.ai.fetchCompanionNote.mockResolvedValue({ note: "a note", source: "fallback" });
});

describe("Owner isolation: reads", () => {
  it("meal ratings ignore ?owner= (the leak found in the audit)", async () => {
    await logRoute.GET();
    expect(mocks.mealLog.fetchDbOwnerMealRatings).toHaveBeenCalledWith(ACCOUNT_A);
    // The handler takes no request at all, so no query parameter can reach it.
    expect(logRoute.GET.length).toBe(0);
  });

  it("catalogue, profile, progress log and saved recipes read only the session owner", async () => {
    await catalogueRoute.GET();
    await profileRoute.GET();
    await progressRoute.GET();
    await recipesRoute.GET();
    expect(mocks.supplies.fetchDbCatalogue).toHaveBeenCalledWith(ACCOUNT_A);
    expect(mocks.profile.fetchDbMealProfile).toHaveBeenCalledWith(ACCOUNT_A);
    expect(mocks.profile.fetchDbWeightLogs).toHaveBeenCalledWith(ACCOUNT_A);
    expect(mocks.recipes.fetchDbSavedRecipes).toHaveBeenCalledWith(ACCOUNT_A);
    expect(everythingPassedToDb()).not.toContain(B);
  });

  it("the AI note route reads only the session owner's priorities and never returns the owner", async () => {
    mocks.profile.fetchDbMealProfile.mockResolvedValue({
      owner: A,
      goal: "Lose weight",
      height: 170,
      weight: 82,
      nutrientPriorities: ["High Protein"],
    });
    const res = await companionRoute.GET(request(`/api/companion?owner=${encodeURIComponent(B)}&mealType=Dinner&tags=High%20Protein`));
    const payload = await res.json();

    expect(mocks.profile.fetchDbMealProfile).toHaveBeenCalledWith(ACCOUNT_A);
    expect(Object.keys(payload).sort()).toEqual(["mealType", "note"]);

    // What is handed to the model layer: meal type, tags, priorities, title. Nothing else.
    const promptInput = mocks.ai.fetchCompanionNote.mock.calls[0][0];
    expect(Object.keys(promptInput).sort()).toEqual(["matchedNutrientTags", "mealTitle", "mealType", "nutrientPriorities"]);
    const serialized = JSON.stringify(promptInput);
    expect(serialized).not.toContain(A);
    expect(serialized).not.toContain("Lose weight");
    expect(serialized).not.toContain("170");
    expect(serialized).not.toContain("82");
  });
});

describe("Owner isolation: writes with a forged owner", () => {
  it("adding a supply", async () => {
    await suppliesRoute.POST(request("/api/notion/supplies", "POST", { kind: "ingredient", name: "Rice", mealTypes: ["Lunch"], owner: B }));
    expect(mocks.supplies.addDbSupply.mock.calls[0][0].owner).toBe(A);
    expect(mocks.supplies.addDbSupply.mock.calls[0][1]).toEqual(ACCOUNT_A);
  });

  it("editing, toggling and deleting a supply", async () => {
    await suppliesRoute.PATCH(request("/api/notion/supplies", "PATCH", { id: "ing-b-1", available: false, owner: B }));
    await suppliesRoute.PATCH(request("/api/notion/supplies", "PATCH", { id: "ing-b-1", name: "Renamed", owner: B }));
    await suppliesRoute.DELETE(request(`/api/notion/supplies?id=ing-b-1&owner=${encodeURIComponent(B)}`, "DELETE"));
    expect(mocks.supplies.updateDbSupplyAvailability).toHaveBeenCalledWith("ing-b-1", false, ACCOUNT_A);
    expect(mocks.supplies.updateDbSupply.mock.calls[0][2]).toEqual(ACCOUNT_A);
    expect(mocks.supplies.deleteDbSupply.mock.calls[0][1]).toEqual(ACCOUNT_A);
  });

  it("logging and rating a meal", async () => {
    await logRoute.POST(request("/api/notion/log", "POST", { mealType: "Lunch", source: "Built", mainIngredient: "Rice", owner: B }));
    await logRoute.PATCH(request("/api/notion/log", "PATCH", { id: "42", rating: "Liked", owner: B }));
    expect(mocks.mealLog.logDbMeal.mock.calls[0][0].owner).toBe(A);
    expect(mocks.mealLog.logDbMeal.mock.calls[0][1]).toEqual(ACCOUNT_A);
    expect(mocks.mealLog.updateDbMealRating).toHaveBeenCalledWith("42", "Liked", ACCOUNT_A);
  });

  it("leftover decisions", async () => {
    await leftoversRoute.POST(request("/api/notion/leftovers", "POST", { hadLeftovers: true, source: "Built", mealType: "Dinner", mainIngredient: "Rice", owner: B }));
    expect(mocks.supplies.handleDbLeftoverDecision.mock.calls[0][0].owner).toBe(A);
    expect(mocks.supplies.handleDbLeftoverDecision.mock.calls[0][1]).toEqual(ACCOUNT_A);
  });

  it("saving the meal profile", async () => {
    await profileRoute.POST(request("/api/notion/profile", "POST", { goal: "Eat healthier", height: 170, weight: 70, owner: B }));
    expect(mocks.profile.saveDbMealProfile.mock.calls[0][0]).not.toHaveProperty("owner");
    expect(mocks.profile.saveDbMealProfile.mock.calls[0][1]).toEqual(ACCOUNT_A);
  });

  it("adding and deleting progress log entries", async () => {
    await progressRoute.POST(request("/api/notion/progress-log", "POST", { weight: 70, date: "2026-11-01", owner: B }));
    await progressRoute.DELETE(request(`/api/notion/progress-log?id=7&owner=${encodeURIComponent(B)}`, "DELETE"));
    expect(mocks.profile.addDbWeightLogEntry).toHaveBeenCalledWith(ACCOUNT_A, 70, "2026-11-01");
    expect(mocks.profile.deleteDbWeightLogEntry).toHaveBeenCalledWith("7", ACCOUNT_A);
  });

  it("creating, updating and deleting saved recipes", async () => {
    await recipesRoute.POST(request("/api/notion/recipes", "POST", { name: "Sunday Rice", mainIngredientId: "ing-1", mealTypes: ["Lunch"], owner: B }));
    await recipesRoute.PATCH(request("/api/notion/recipes", "PATCH", { id: "recipe-b-1", name: "Taken over", owner: B }));
    await recipesRoute.DELETE(request(`/api/notion/recipes?id=recipe-b-1&owner=${encodeURIComponent(B)}`, "DELETE"));
    expect(mocks.recipes.createDbSavedRecipe.mock.calls[0][0].owner).toBe(A);
    expect(mocks.recipes.createDbSavedRecipe.mock.calls[0][1]).toEqual(ACCOUNT_A);
    expect(mocks.recipes.updateDbSavedRecipe.mock.calls[0][2]).toEqual(ACCOUNT_A);
    expect(mocks.recipes.updateDbSavedRecipe.mock.calls[0][1]).not.toHaveProperty("owner");
    expect(mocks.recipes.deleteDbSavedRecipe).toHaveBeenCalledWith("recipe-b-1", ACCOUNT_A);
  });

  it("no forged owner name ever reaches the database layer", async () => {
    await suppliesRoute.POST(request("/api/notion/supplies", "POST", { kind: "ready_meal", name: "Jollof", mealTypes: ["Dinner"], owner: B }));
    await logRoute.POST(request("/api/notion/log", "POST", { mealType: "Dinner", source: "Ready Meal", readyMeal: "Jollof", owner: B }));
    await profileRoute.POST(request("/api/notion/profile", "POST", { goal: "Gain weight", owner: B }));
    await recipesRoute.POST(request("/api/notion/recipes", "POST", { name: "X", mainIngredientId: "ing-1", mealTypes: ["Lunch"], owner: B }));
    expect(everythingPassedToDb()).not.toContain(B);
  });

  it("a forged user id in the body or query string is ignored", async () => {
    const forged = { userId: B_USER_ID, user_id: B_USER_ID, account: { userId: B_USER_ID, ownerName: B } };
    await suppliesRoute.POST(request(`/api/notion/supplies?userId=${B_USER_ID}`, "POST", { kind: "ingredient", name: "Rice", mealTypes: ["Lunch"], ...forged }));
    await logRoute.POST(request(`/api/notion/log?user_id=${B_USER_ID}`, "POST", { mealType: "Lunch", source: "Built", mainIngredient: "Rice", ...forged }));
    await profileRoute.POST(request("/api/notion/profile", "POST", { goal: "Eat healthier", ...forged }));
    await progressRoute.POST(request("/api/notion/progress-log", "POST", { weight: 70, date: "2026-11-01", ...forged }));
    await recipesRoute.POST(request("/api/notion/recipes", "POST", { name: "X", mainIngredientId: "ing-1", mealTypes: ["Lunch"], ...forged }));

    const accountsUsed = [
      mocks.supplies.addDbSupply.mock.calls[0][1],
      mocks.mealLog.logDbMeal.mock.calls[0][1],
      mocks.profile.saveDbMealProfile.mock.calls[0][1],
      mocks.profile.addDbWeightLogEntry.mock.calls[0][0],
      mocks.recipes.createDbSavedRecipe.mock.calls[0][1],
    ];
    expect(accountsUsed).toEqual(accountsUsed.map(() => ACCOUNT_A));
    expect(everythingPassedToDb()).not.toContain(`"userId":${B_USER_ID}`);
    expect(everythingPassedToDb()).not.toContain("user_id");
  });

  it("two accounts with the same owner name are still different accounts", async () => {
    signInAs(A, "7");
    await catalogueRoute.GET();
    signInAs(A, "8");
    await catalogueRoute.GET();
    expect(mocks.supplies.fetchDbCatalogue.mock.calls.map((call) => call[0].userId)).toEqual([7, 8]);
  });
});

describe("Sessions without a usable account id", () => {
  it.each([undefined, "", "abc", "0", "-3", "1; DROP TABLE users", "1.5"])("id %j is refused", async (id) => {
    signInAs(A, id as string | undefined);
    mocks.auth.mockResolvedValue({ user: { id, ownerName: A, name: A } });
    const res = await catalogueRoute.GET();
    expect(res.status).toBe(401);
    expect(everythingPassedToDb()).toBe("[]");
  });
});

describe("Signed-out requests", () => {
  it("every data route answers 401 and touches nothing", async () => {
    signInAs(null);
    const responses = await Promise.all([
      catalogueRoute.GET(),
      catalogueRoute.POST(),
      suppliesRoute.POST(request("/api/notion/supplies", "POST", { kind: "ingredient", name: "Rice", mealTypes: [] })),
      suppliesRoute.PATCH(request("/api/notion/supplies", "PATCH", { id: "x", available: true })),
      suppliesRoute.DELETE(request("/api/notion/supplies?id=x", "DELETE")),
      logRoute.GET(),
      logRoute.POST(request("/api/notion/log", "POST", { mealType: "Lunch", source: "Built" })),
      logRoute.PATCH(request("/api/notion/log", "PATCH", { id: "1", rating: "Liked" })),
      leftoversRoute.POST(request("/api/notion/leftovers", "POST", { hadLeftovers: false, source: "Built", mealType: "Lunch" })),
      profileRoute.GET(),
      profileRoute.POST(request("/api/notion/profile", "POST", { goal: "Eat healthier" })),
      progressRoute.GET(),
      progressRoute.POST(request("/api/notion/progress-log", "POST", { weight: 70 })),
      progressRoute.DELETE(request("/api/notion/progress-log?id=1", "DELETE")),
      recipesRoute.GET(),
      recipesRoute.POST(request("/api/notion/recipes", "POST", { name: "X", mainIngredientId: "i", mealTypes: ["Lunch"] })),
      recipesRoute.PATCH(request("/api/notion/recipes", "PATCH", { id: "r" })),
      recipesRoute.DELETE(request("/api/notion/recipes?id=r", "DELETE")),
      companionRoute.GET(request("/api/companion?mealType=Lunch")),
    ]);
    expect(responses.map((r) => r.status)).toEqual(responses.map(() => 401));
    expect(everythingPassedToDb()).toBe("[]");
    expect(mocks.ai.fetchCompanionNote).not.toHaveBeenCalled();
  });
});

describe("Input validation at the API boundary", () => {
  it.each([
    ["supply with an unknown kind", () => suppliesRoute.POST(request("/api/notion/supplies", "POST", { kind: "weapon", name: "x" }))],
    ["supply with an over-long name", () => suppliesRoute.POST(request("/api/notion/supplies", "POST", { kind: "ingredient", name: "x".repeat(500) }))],
    ["supply with an unknown role", () => suppliesRoute.POST(request("/api/notion/supplies", "POST", { kind: "ingredient", name: "Rice", role: "Admin" }))],
    ["meal log with an unknown meal type", () => logRoute.POST(request("/api/notion/log", "POST", { mealType: "Brunch", source: "Built" }))],
    ["rating with a non-numeric id", () => logRoute.PATCH(request("/api/notion/log", "PATCH", { id: "1 OR 1=1", rating: "Liked" }))],
    ["profile with an unknown goal", () => profileRoute.POST(request("/api/notion/profile", "POST", { goal: "Become invisible" }))],
    ["progress entry with a negative weight", () => progressRoute.POST(request("/api/notion/progress-log", "POST", { weight: -4 }))],
    ["progress entry with a malformed date", () => progressRoute.POST(request("/api/notion/progress-log", "POST", { weight: 70, date: "yesterday" }))],
    ["progress delete with a non-numeric id", () => progressRoute.DELETE(request("/api/notion/progress-log?id=abc", "DELETE"))],
    ["recipe with a javascript: source link", () => recipesRoute.POST(request("/api/notion/recipes", "POST", { name: "X", mainIngredientId: "i", mealTypes: ["Lunch"], sourceUrl: "javascript:alert(1)" }))],
    ["malformed JSON", () => suppliesRoute.POST(new NextRequest("http://localhost/api/notion/supplies", { method: "POST", body: "{not json" }))],
  ])("rejects a %s with 400", async (_label, send) => {
    const res = await send();
    expect(res.status).toBe(400);
    expect(everythingPassedToDb()).toBe("[]");
  });
});
