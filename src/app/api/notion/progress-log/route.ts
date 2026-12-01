import { auth } from "@/auth";
import { parseWeightEntry, readJson } from "@/lib/api-validation";
import { getSessionAccount } from "@/lib/owner-authorization";
import {
  addDbWeightLogEntry,
  deleteDbWeightLogEntry,
  fetchDbWeightLogs,
} from "@/lib/db-profile";
import { NextRequest, NextResponse } from "next/server";
import { writeResponse } from "@/lib/api-response";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-cache, no-store, must-revalidate" };

// Errors are logged without their payload: this route handles weight entries.
export async function GET() {
  try {
    const account = getSessionAccount(await auth());
    if (!account) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const logs = await fetchDbWeightLogs(account);
    return NextResponse.json({ logs }, { headers: NO_STORE });
  } catch {
    console.error("API error fetching progress log");
    return NextResponse.json(
      { error: "Failed to fetch weight logs" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const account = getSessionAccount(await auth());
    if (!account) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const parsed = parseWeightEntry(await readJson(req));
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

    const result = await addDbWeightLogEntry(account, parsed.value.weight, parsed.value.date);
    return writeResponse(result, { headers: NO_STORE });
  } catch {
    console.error("API error adding progress log entry");
    return NextResponse.json(
      { error: "Failed to add weight log" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const account = getSessionAccount(await auth());
    if (!account) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    let id = new URL(req.url).searchParams.get("id");
    if (!id) {
      const body = await readJson(req);
      const bodyId = body && typeof body === "object" ? (body as { id?: unknown }).id : undefined;
      id = typeof bodyId === "string" || typeof bodyId === "number" ? String(bodyId) : null;
    }

    if (!id || !/^\d{1,18}$/.test(id)) {
      return NextResponse.json(
        { error: "Entry ID is required" },
        { status: 400 }
      );
    }

    const result = await deleteDbWeightLogEntry(id, account);
    return writeResponse(result);
  } catch {
    console.error("API error deleting progress log entry");
    return NextResponse.json(
      { error: "Failed to delete weight log" },
      { status: 500 }
    );
  }
}
