import { auth } from "@/auth";
import { cleanFoodQuery, searchFoodEnergy } from "@/lib/food-energy";
import { getSessionAccount } from "@/lib/owner-authorization";
import { foodLookupLimiter } from "@/lib/rate-limit";
import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };

/** GET /api/food-energy?q=white rice → calories per 100 g matches from USDA FoodData Central. */
export async function GET(req: NextRequest) {
  try {
    const account = getSessionAccount(await auth());
    if (!account) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const query = cleanFoodQuery(req.nextUrl.searchParams.get("q"));
    if (!query) return NextResponse.json({ error: "Type at least two letters to search." }, { status: 400 });

    if (!foodLookupLimiter.consume(String(account.userId))) {
      return NextResponse.json(
        { error: "That's a lot of lookups. Try again in a little while, or type the number in." },
        { status: 429, headers: NO_STORE }
      );
    }

    const result = await searchFoodEnergy(query);
    if (!result.ok) {
      const message =
        result.reason === "not_configured"
          ? "Calorie lookup isn't set up here yet. You can type the number in."
          : "The food database didn't answer. Try again, or type the number in.";
      return NextResponse.json({ error: message, reason: result.reason }, { status: 503, headers: NO_STORE });
    }
    return NextResponse.json({ matches: result.matches }, { headers: NO_STORE });
  } catch (error) {
    console.error("Error in GET /api/food-energy:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
