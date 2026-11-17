import { sanitizeMealWithAI } from "@/lib/meal-sanitizer";
import { auth } from "@/auth";
import { readJson } from "@/lib/api-validation";
import { getSessionOwner } from "@/lib/owner-authorization";
import { validateCurateRequest } from "@/lib/curate-validation";
import { aiDailyLimiter } from "@/lib/rate-limit";
import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Wording only: returns a nicer title and one-line note for a meal the rule engine
 * already built. It never returns anything that changes which ingredients are in the meal.
 */
export async function POST(req: NextRequest) {
  try {
    const owner = getSessionOwner(await auth());
    if (!owner) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    const validated = validateCurateRequest(await readJson(req));
    if (!validated.ok) {
      return NextResponse.json(
        { success: false, error: "Invalid meal curation payload" },
        { status: 400 }
      );
    }
    if (!aiDailyLimiter.consume(owner.toLowerCase())) {
      return NextResponse.json({ success: false, fallback: true });
    }

    const sanitized = await sanitizeMealWithAI(validated.value);
    if (!sanitized) {
      return NextResponse.json({ success: false, fallback: true });
    }

    return NextResponse.json({
      success: true,
      dishName: sanitized.dishName,
      culinaryNote: sanitized.culinaryNote,
    });
  } catch {
    return NextResponse.json({ success: false, fallback: true });
  }
}
