import { auth } from "@/auth";
import { MEAL_TYPES, NUTRIENT_TAGS } from "@/lib/api-validation";
import { fetchDbMealProfile } from "@/lib/db-profile";
import { fetchCompanionNote, getDefaultFallbackNote } from "@/lib/openrouter";
import { getSessionAccount } from "@/lib/owner-authorization";
import { aiDailyLimiter } from "@/lib/rate-limit";
import { MealType, NutrientTag } from "@/lib/types";
import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-cache, no-store, must-revalidate" };
const MAX_TITLE_LENGTH = 120;

function parseMealType(value: string | null): MealType {
  return MEAL_TYPES.find((type) => type === value) ?? "Lunch";
}

function parseTags(value: string | null): NutrientTag[] {
  if (!value) return [];
  const requested = value.split(",").map((tag) => tag.trim());
  return NUTRIENT_TAGS.filter((tag) => requested.includes(tag));
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const mealType = parseMealType(searchParams.get("mealType"));

  try {
    const account = getSessionAccount(await auth());
    if (!account) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const matchedNutrientTags = parseTags(searchParams.get("tags"));
    const mealTitle = searchParams.get("mealTitle")?.trim().slice(0, MAX_TITLE_LENGTH) || undefined;

    // Only the nutrient priorities are read from the profile, and only to pick which
    // of the meal's own tags to mention. Goal, height and weight never leave the database here.
    const profile = await fetchDbMealProfile(account);

    const { note } = await fetchCompanionNote(
      {
        mealType,
        nutrientPriorities: profile?.nutrientPriorities,
        matchedNutrientTags,
        mealTitle,
      },
      () => aiDailyLimiter.consume(String(account.userId))
    );

    return NextResponse.json({ note, mealType }, { headers: NO_STORE });
  } catch {
    console.error("API error in companion route");
    return NextResponse.json({ note: getDefaultFallbackNote(mealType), mealType }, { headers: NO_STORE });
  }
}
