import { auth } from "@/auth";
import { getSessionAccount } from "@/lib/owner-authorization";
import { fetchDbCatalogue, seedStarterPantryForOwner } from "@/lib/db-supplies";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-cache, no-store, must-revalidate" };

export async function GET() {
  try {
    const account = getSessionAccount(await auth());
    if (!account) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const catalogue = await fetchDbCatalogue(account);
    return NextResponse.json(catalogue, { headers: NO_STORE });
  } catch (error) {
    console.error("API error fetching catalogue:", error);
    return NextResponse.json(
      { error: "Failed to fetch catalogue" },
      { status: 503, headers: NO_STORE }
    );
  }
}

export async function POST() {
  try {
    const account = getSessionAccount(await auth());
    if (!account) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    await seedStarterPantryForOwner(account);
    const catalogue = await fetchDbCatalogue(account);
    return NextResponse.json(catalogue, { headers: NO_STORE });
  } catch (error) {
    console.error("API error seeding starter catalogue:", error);
    return NextResponse.json(
      { error: "Failed to seed starter catalogue" },
      { status: 500 }
    );
  }
}
