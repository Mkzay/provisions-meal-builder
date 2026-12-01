import { auth } from "@/auth";
import { parseProfile, readJson } from "@/lib/api-validation";
import { getSessionAccount } from "@/lib/owner-authorization";
import { fetchDbMealProfile, saveDbMealProfile } from "@/lib/db-profile";
import { NextRequest, NextResponse } from "next/server";
import { writeResponse } from "@/lib/api-response";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-cache, no-store, must-revalidate" };

// Errors are logged without their payload: this route handles goal, height and weight.
export async function GET() {
  try {
    const account = getSessionAccount(await auth());
    if (!account) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const profile = await fetchDbMealProfile(account);
    return NextResponse.json({ profile }, { headers: NO_STORE });
  } catch {
    console.error("API error fetching meal profile");
    return NextResponse.json(
      { error: "Failed to fetch meal profile" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const account = getSessionAccount(await auth());
    if (!account) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const parsed = parseProfile(await readJson(req));
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

    const result = await saveDbMealProfile(parsed.value, account);
    if (!result.success) {
      return NextResponse.json({ error: "Failed to save meal profile" }, { status: 500 });
    }
    return writeResponse(result, { headers: NO_STORE });
  } catch {
    console.error("API error saving meal profile");
    return NextResponse.json(
      { error: "Failed to save meal profile" },
      { status: 500 }
    );
  }
}
