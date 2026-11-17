/**
 * One way to send a change to the server and learn, plainly, whether it stuck.
 * fetch() only throws when the network is down; a 500 or a 400 resolves normally,
 * which is how failed saves used to pass unnoticed.
 */

export type FailureReason = "offline" | "server" | "auth" | "rejected";

export type SendResult<T> = { ok: true; data: T | null } | { ok: false; reason: FailureReason };

export async function sendJson<T = unknown>(
  url: string,
  method: "POST" | "PATCH" | "DELETE",
  body?: unknown,
  init?: RequestInit
): Promise<SendResult<T>> {
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      method,
      headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    return { ok: false, reason: "offline" };
  }

  if (res.ok) {
    let data: T | null = null;
    try {
      data = (await res.json()) as T;
    } catch {
      // An empty or non-JSON body is still a success.
    }
    return { ok: true, data };
  }

  if (res.status === 401 || res.status === 403) return { ok: false, reason: "auth" };
  if (res.status >= 500 || res.status === 429) return { ok: false, reason: "server" };
  return { ok: false, reason: "rejected" };
}

/** True when trying the same request again later could succeed. */
export function canRetryLater(reason: FailureReason): boolean {
  return reason === "offline" || reason === "server";
}

export function describeFailure(reason: FailureReason): string {
  switch (reason) {
    case "offline":
      return "You seem to be offline.";
    case "server":
      return "We couldn't reach the server.";
    case "auth":
      return "You've been signed out. Sign in again to save changes.";
    case "rejected":
      return "The server didn't accept it.";
  }
}

export const SAVED_ON_DEVICE_MESSAGE = "Saved on this device for now. It will sync once the connection is back.";

/** Puts removed items back where they were. Used to undo a delete. */
export function restoreAt<T extends { id: string }>(list: T[], removed: Array<{ item: T; index: number }>): T[] {
  const next = [...list];
  [...removed]
    .sort((a, b) => a.index - b.index)
    .forEach(({ item, index }) => {
      if (next.some((existing) => existing.id === item.id)) return;
      next.splice(Math.min(index, next.length), 0, item);
    });
  return next;
}
