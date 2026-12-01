import { auth } from "@/auth";
import { parseMealLog, parseRatingUpdate, readJson } from "@/lib/api-validation";
import { getSessionAccount } from "@/lib/owner-authorization";
import {
  fetchDbOwnerMealRatings,
  logDbMeal,
  updateDbMealRating,
} from "@/lib/db-meal-log";
import { NextRequest, NextResponse } from "next/server";
import { writeResponse } from "@/lib/api-response";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const account = getSessionAccount(await auth());
    if (!account) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const parsed = parseMealLog(await readJson(req), account.ownerName);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

    const result = await logDbMeal(parsed.value, account);
    return writeResponse(result);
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
    const account = getSessionAccount(await auth());
    if (!account) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const parsed = parseRatingUpdate(await readJson(req));
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

    const result = await updateDbMealRating(parsed.value.id, parsed.value.rating, account);
    return writeResponse(result);
  } catch (error) {
    console.error("API error updating meal rating:", error);
    return NextResponse.json(
      { error: "Internal server error updating rating" },
      { status: 500 }
    );
  }
}

/** Ratings always belong to the signed-in account. No query parameter can change that. */
export async function GET() {
  try {
    const account = getSessionAccount(await auth());
    if (!account) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const ratings = await fetchDbOwnerMealRatings(account);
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
