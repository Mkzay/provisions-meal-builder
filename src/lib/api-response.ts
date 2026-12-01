import { NextResponse } from "next/server";

/**
 * Responds to a write. The database helpers return `{ success: false }` only when the
 * thing to change was not found (database errors throw, and the route answers 5xx).
 * Not found becomes a 404, so the app undoes the change and says so, instead of
 * reading a 200 as "saved". A 5xx tells the app to keep the change and retry later.
 */
export function writeResponse(result: object, init: ResponseInit = {}): NextResponse {
  const notFound = (result as { success?: unknown }).success === false;
  return NextResponse.json(result, { ...init, status: notFound ? 404 : init.status ?? 200 });
}
