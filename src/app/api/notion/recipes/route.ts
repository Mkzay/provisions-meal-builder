import { auth } from "@/auth";
import { parseId, parseRecipeCreate, parseRecipeUpdate, readJson } from "@/lib/api-validation";
import {
  createDbSavedRecipe,
  deleteDbSavedRecipe,
  fetchDbSavedRecipes,
  updateDbSavedRecipe,
} from "@/lib/db-recipes";
import { getSessionOwner } from "@/lib/owner-authorization";
import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const owner = getSessionOwner(await auth());
    if (!owner) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const recipes = await fetchDbSavedRecipes(owner);
    return NextResponse.json(
      { recipes },
      { headers: { "Cache-Control": "private, no-cache, no-store, must-revalidate" } }
    );
  } catch (error) {
    console.error("API error fetching saved recipes:", error);
    return NextResponse.json(
      { error: "Failed to fetch saved recipes" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const owner = getSessionOwner(await auth());
    if (!owner) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const parsed = parseRecipeCreate(await readJson(req), owner);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

    const result = await createDbSavedRecipe(parsed.value);
    return NextResponse.json(result);
  } catch (error) {
    console.error("API error creating saved recipe:", error);
    return NextResponse.json(
      { error: "Failed to create saved recipe" },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const owner = getSessionOwner(await auth());
    if (!owner) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const parsed = parseRecipeUpdate(await readJson(req));
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

    const result = await updateDbSavedRecipe(parsed.value.id, parsed.value.updates, owner);
    if (!result.success) {
      return NextResponse.json(
        { error: "Failed to update saved recipe or not found" },
        { status: 404 }
      );
    }

    return NextResponse.json(result);
  } catch (error) {
    console.error("API error updating saved recipe:", error);
    return NextResponse.json(
      { error: "Internal server error updating recipe" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const owner = getSessionOwner(await auth());
    if (!owner) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    let id = parseId(new URL(req.url).searchParams.get("id"));
    if (!id) {
      const body = await readJson(req);
      id = body && typeof body === "object" ? parseId((body as { id?: unknown }).id) : undefined;
    }

    if (!id) {
      return NextResponse.json(
        { error: "Recipe ID is required" },
        { status: 400 }
      );
    }

    const result = await deleteDbSavedRecipe(id, owner);
    return NextResponse.json(result);
  } catch (error) {
    console.error("API error deleting saved recipe:", error);
    return NextResponse.json(
      { error: "Failed to delete saved recipe" },
      { status: 500 }
    );
  }
}
