import { auth } from "@/auth";
import { parseId, parseName, parseSupplyCreate, parseSupplyUpdate, readJson } from "@/lib/api-validation";
import { getSessionOwner } from "@/lib/owner-authorization";
import {
  addDbSupply,
  deleteDbSupply,
  updateDbSupply,
  updateDbSupplyAvailability,
} from "@/lib/db-supplies";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const owner = getSessionOwner(await auth());
    if (!owner) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const parsed = parseSupplyCreate(await readJson(request), owner);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

    const result = await addDbSupply(parsed.value);
    return NextResponse.json(result);
  } catch (error) {
    console.error("Error in POST /api/notion/supplies:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const owner = getSessionOwner(await auth());
    if (!owner) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const parsed = parseSupplyUpdate(await readJson(request));
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const { id, available, name, role, mealTypes } = parsed.value;

    if (typeof available === "boolean" && !name && !role && !mealTypes) {
      const result = await updateDbSupplyAvailability(id, available, owner);
      return NextResponse.json(result);
    }

    const result = await updateDbSupply(id, { name, role, mealTypes, available }, owner);
    return NextResponse.json(result);
  } catch (error) {
    console.error("Error in PATCH /api/notion/supplies:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const owner = getSessionOwner(await auth());
    if (!owner) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { searchParams } = new URL(request.url);
    let id = parseId(searchParams.get("id"));
    let name = parseName(searchParams.get("name"));

    if (!id && !name) {
      const body = await readJson(request);
      if (body && typeof body === "object") {
        const fields = body as { id?: unknown; name?: unknown };
        id = parseId(fields.id);
        name = parseName(fields.name);
      }
    }

    if (!id && !name) {
      return NextResponse.json(
        { error: "Missing required id or name parameter" },
        { status: 400 }
      );
    }

    const result = await deleteDbSupply(id || "", owner, name);
    return NextResponse.json(result);
  } catch (error) {
    console.error("Error in DELETE /api/notion/supplies:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
