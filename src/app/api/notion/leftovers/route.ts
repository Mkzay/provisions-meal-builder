import { auth } from "@/auth";
import { parseLeftoverDecision, readJson } from "@/lib/api-validation";
import { getSessionOwner } from "@/lib/owner-authorization";
import { handleDbLeftoverDecision } from "@/lib/db-supplies";
import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const owner = getSessionOwner(await auth());
    if (!owner) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const parsed = parseLeftoverDecision(await readJson(req), owner);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

    const result = await handleDbLeftoverDecision(parsed.value);
    return NextResponse.json(result);
  } catch (error) {
    console.error("API error handling leftovers:", error);
    return NextResponse.json(
      { error: "Internal server error handling leftovers" },
      { status: 500 }
    );
  }
}
