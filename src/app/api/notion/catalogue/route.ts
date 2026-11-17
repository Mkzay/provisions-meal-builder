import { auth } from "@/auth";
import { getSessionOwner } from "@/lib/owner-authorization";
import { fetchDbCatalogue, seedStarterPantryForOwner } from "@/lib/db-supplies";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-cache, no-store, must-revalidate" };

export async function GET() {
  try {
    const owner = getSessionOwner(await auth());
    if (!owner) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const catalogue = await fetchDbCatalogue(owner);
    return NextResponse.json(catalogue, { headers: NO_STORE });
  } catch (error) {
    console.error("API error fetching catalogue:", error);
    return NextResponse.json(
      { error: "Failed to fetch catalogue" },
      { status: 500 }
    );
  }
}

export async function POST() {
  try {
    const owner = getSessionOwner(await auth());
    if (!owner) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    await seedStarterPantryForOwner(owner);
    const catalogue = await fetchDbCatalogue(owner);
    return NextResponse.json(catalogue, { headers: NO_STORE });
  } catch (error) {
    console.error("API error seeding starter catalogue:", error);
    return NextResponse.json(
      { error: "Failed to seed starter catalogue" },
      { status: 500 }
    );
  }
}
