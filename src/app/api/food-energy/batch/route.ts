import { auth } from "@/auth";
import { readJson } from "@/lib/api-validation";
import { cleanFoodQuery, FOOD_BATCH_SIZE, FoodEnergyMatch, searchFoodEnergy } from "@/lib/food-energy";
import { getSessionAccount } from "@/lib/owner-authorization";
import { foodBatchLimiter } from "@/lib/rate-limit";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };
const MAX_BATCH = FOOD_BATCH_SIZE;

/**
 * POST /api/food-energy/batch  { names: string[] }  →  { results: [{ name, matches }] }
 * Looks up several kitchen items at once for "Fill in calories". Only the names are sent on.
 */
export async function POST(request: Request) {
  try {
    const account = getSessionAccount(await auth());
    if (!account) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const body = (await readJson(request)) as { names?: unknown } | null;
    const raw = Array.isArray(body?.names) ? body.names : null;
    if (!raw || raw.length === 0 || raw.length > MAX_BATCH || raw.some((n) => typeof n !== "string")) {
      return NextResponse.json({ error: `Send between 1 and ${MAX_BATCH} item names.` }, { status: 400 });
    }

    if (!foodBatchLimiter.consume(String(account.userId))) {
      return NextResponse.json(
        { error: "That's a lot of lookups. Try again in a little while." },
        { status: 429, headers: NO_STORE }
      );
    }

    const results: Array<{ name: string; matches: FoodEnergyMatch[]; error?: string }> = [];
    // A few at a time: quick, without bursting the food database's rate limit.
    const names = raw as string[];
    for (let i = 0; i < names.length; i += 4) {
      const chunk = names.slice(i, i + 4);
      const done = await Promise.all(
        chunk.map(async (name) => {
          const query = cleanFoodQuery(name);
          if (!query) return { name, matches: [] };
          const result = await searchFoodEnergy(query);
          if (result.ok) return { name, matches: result.matches };
          return {
            name,
            matches: [],
            error: result.reason === "not_configured" ? "not_configured" : "unavailable",
          };
        })
      );
      results.push(...done);
    }

    if (results.length > 0 && results.every((r) => r.error === "not_configured")) {
      return NextResponse.json(
        { error: "Calorie lookup isn't set up here yet. You can type the numbers in." },
        { status: 503, headers: NO_STORE }
      );
    }
    return NextResponse.json({ results }, { headers: NO_STORE });
  } catch (error) {
    console.error("Error in POST /api/food-energy/batch:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
