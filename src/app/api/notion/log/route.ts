import { auth } from "@/auth";
import { parseMealLog, parseRatingUpdate, readJson } from "@/lib/api-validation";
import { getSessionOwner } from "@/lib/owner-authorization";
import {
  fetchDbOwnerMealRatings,
  logDbMeal,
  updateDbMealRating,
} from "@/lib/db-meal-log";
import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const owner = getSessionOwner(await auth());
    if (!owner) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const parsed = parseMealLog(await readJson(req), owner);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

    const result = await logDbMeal(parsed.value);
    return NextResponse.json(result);
  } catch (error) {
    console.error("API error logging meal:", error);
    return NextResponse.json(
      { error: "Internal server error logging meal" },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const owner = getSessionOwner(await auth());
    if (!owner) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const parsed = parseRatingUpdate(await readJson(req));
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

    const result = await updateDbMealRating(parsed.value.id, parsed.value.rating, owner);
    return NextResponse.json(result);
  } catch (error) {
    console.error("API error updating meal rating:", error);
    return NextResponse.json(
      { error: "Internal server error updating rating" },
      { status: 500 }
    );
  }
}

/** Ratings always belong to the signed-in owner. No query parameter can change that. */
export async function GET() {
  try {
    const owner = getSessionOwner(await auth());
    if (!owner) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const ratings = await fetchDbOwnerMealRatings(owner);
    return NextResponse.json(
      { ratings },
      { headers: { "Cache-Control": "private, no-cache, no-store, must-revalidate" } }
    );
  } catch (error) {
    console.error("API error fetching meal ratings:", error);
    return NextResponse.json(
      { error: "Internal server error fetching ratings" },
      { status: 500 }
    );
  }
}
