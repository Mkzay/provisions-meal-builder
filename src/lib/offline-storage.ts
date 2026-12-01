import {
  AddSupplyInput,
  EMPTY_CATALOGUE,
  KitchenCatalogue,
  LeftoverDecision,
  MealLogEntry,
  MealRating,
  ReadyMeal,
} from "./types";

function getCatalogueKey(owner?: string): string {
  const o = (owner || "default").trim().toLowerCase();
  return `provisions_catalogue_cache_${o}_v1`;
}

const OFFLINE_OUTBOX_KEY = "provisions_offline_outbox_v1";
/** Fired on window whenever the outbox changes, so the screen can show how many changes are waiting. */
export const OUTBOX_CHANGE_EVENT = "provisions-outbox-change";

function announceOutboxChange(): void {
  try {
    window.dispatchEvent(new Event(OUTBOX_CHANGE_EVENT));
  } catch {
    // No window (tests, server): nothing is listening.
  }
}

/**
 * A new id for an item made on this device: "ing-<uuid>" or "ready-<uuid>". The server
 * keeps it, so edits and deletes queued while offline still find the item later.
 */
export function newItemId(kind: "ingredient" | "ready_meal"): string {
  const prefix = kind === "ingredient" ? "ing" : "ready";
  const uuid =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${uuid}`;
}
export type OfflineMutation = {
  type: string;
  payload: MealLogEntry | LeftoverDecision | AddSupplyInput | Record<string, unknown>;
  timestamp: number;
  /** Lets a later action (a rating) find this entry while it is still waiting. */
  id?: string;
  /** Edits and deletes say how to replay; entries without these are POSTs (the original format). */
  method?: "POST" | "PATCH" | "DELETE";
  url?: string;
};

export type QueueOptions = { method?: "POST" | "PATCH" | "DELETE"; url?: string };

export function loadCachedCatalogue(owner?: string): KitchenCatalogue {
  if (typeof window === "undefined") {
    return EMPTY_CATALOGUE;
  }

  try {
    const item = localStorage.getItem(getCatalogueKey(owner));
    if (!item) return EMPTY_CATALOGUE;
    const parsed = JSON.parse(item);
    return parsed;
  } catch (e) {
    console.error("Failed to load catalogue from localStorage:", e);
    return EMPTY_CATALOGUE;
  }
}

export function saveCachedCatalogue(catalogue: KitchenCatalogue, owner?: string): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(getCatalogueKey(owner), JSON.stringify(catalogue));
  } catch (e) {
    console.error("Failed to save catalogue to localStorage:", e);
  }
}

/** Saves a change to send later. Returns the queued entry's id, or undefined if storage failed. */
export function queueOfflineMutation(
  type: "log" | "leftovers" | "supplies",
  payload: OfflineMutation["payload"],
  options: QueueOptions = {}
): string | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    const outboxRaw = localStorage.getItem(OFFLINE_OUTBOX_KEY);
    const outbox: OfflineMutation[] = outboxRaw ? JSON.parse(outboxRaw) : [];
    const id = `q-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    outbox.push({ type, payload, timestamp: Date.now(), id, ...options });
    localStorage.setItem(OFFLINE_OUTBOX_KEY, JSON.stringify(outbox));
    announceOutboxChange();
    return id;
  } catch (e) {
    console.error("Failed to queue offline mutation:", e);
    return undefined;
  }
}

/**
 * Adds a rating to a meal log that is still waiting to be sent, so both reach the
 * server together. Returns false if that entry has already gone (or never queued).
 */
export function attachRatingToQueuedLog(queuedId: string, rating: MealRating): boolean {
  const outbox = getOfflineOutbox();
  const entry = outbox.find((e) => e.id === queuedId && e.type === "log" && (e.method ?? "POST") === "POST");
  if (!entry) return false;
  entry.payload = { ...(entry.payload as MealLogEntry), rating };
  saveOfflineOutbox(outbox);
  return true;
}

/** Where and how a queued entry is sent. Older entries (no method or url) are POSTs by type. */
export function replayTarget(entry: OfflineMutation): { url: string; method: "POST" | "PATCH" | "DELETE"; body?: unknown } {
  const method = entry.method ?? "POST";
  const url =
    entry.url ?? (entry.type === "log" ? "/api/notion/log" : entry.type === "leftovers" ? "/api/notion/leftovers" : "/api/notion/supplies");
  return { url, method, body: method === "DELETE" ? undefined : entry.payload };
}

export function getOfflineOutbox(): OfflineMutation[] {
  if (typeof window === "undefined") return [];
  try {
    const outboxRaw = localStorage.getItem(OFFLINE_OUTBOX_KEY);
    return outboxRaw ? JSON.parse(outboxRaw) : [];
  } catch {
    return [];
  }
}

export async function replayOfflineMutations(
  entries: OfflineMutation[],
  send: (entry: OfflineMutation) => Promise<boolean>
): Promise<OfflineMutation[]> {
  const remaining: OfflineMutation[] = [];
  for (const entry of entries) {
    if (remaining.length > 0 || !(await send(entry))) {
      remaining.push(entry);
    }
  }
  return remaining;
}

export function saveOfflineOutbox(entries: OfflineMutation[]): void {
  if (typeof window === "undefined") return;
  if (entries.length === 0) localStorage.removeItem(OFFLINE_OUTBOX_KEY);
  else localStorage.setItem(OFFLINE_OUTBOX_KEY, JSON.stringify(entries));
  announceOutboxChange();
}

export function clearOfflineOutbox(): void {
  if (typeof window === "undefined") return;
  localStorage.removeItem(OFFLINE_OUTBOX_KEY);
  announceOutboxChange();
}

/** How many changes are waiting on this device to be sent. */
export function countPendingChanges(): number {
  return getOfflineOutbox().length;
}

// Optimistic updates for local instant UI feedback
export function applyOptimisticLeftover(
  catalogue: KitchenCatalogue,
  decision: LeftoverDecision
): KitchenCatalogue {
  const nextCatalogue = { ...catalogue };

  if (decision.source === "Ready Meal" && !decision.hadLeftovers && decision.readyMealId) {
    // Mark ready meal as unavailable locally
    nextCatalogue.readyMeals = nextCatalogue.readyMeals.map((rm) =>
      rm.id === decision.readyMealId ? { ...rm, available: false } : rm
    );
  } else if (decision.source === "Built" && decision.hadLeftovers) {
    const newName =
      decision.customName ||
      (decision.protein
        ? `${decision.mainIngredient} + ${decision.protein}`
        : decision.mainIngredient || "Leftover Meal");

    const newReadyMeal: ReadyMeal = {
      id: decision.newReadyMealId || newItemId("ready_meal"),
      name: newName,
      mealTypes: [decision.mealType],
      owner: decision.owner || "User",
      available: true,
    };

    nextCatalogue.readyMeals = [newReadyMeal, ...nextCatalogue.readyMeals];
  }

  saveCachedCatalogue(nextCatalogue, decision.owner);
  return nextCatalogue;
}

const LAST_OWNER_KEY = "provisions_last_owner_v1";

/** Remembers whose kitchen this device last opened, so it can open offline. Cleared on sign-out. */
export function rememberOwner(owner: string): void {
  try {
    localStorage.setItem(LAST_OWNER_KEY, owner);
  } catch {
    // Storage unavailable: the app just won't open offline.
  }
}

export function getRememberedOwner(): string | null {
  try {
    return localStorage.getItem(LAST_OWNER_KEY);
  } catch {
    return null;
  }
}

const DEVICE_CACHE_PREFIXES = [
  LAST_OWNER_KEY,
  "provisions_catalogue_cache_",
  "provisions_profile_cache_",
  "provisions_companion_note_",
  "provisions_note_dismissed_",
  OFFLINE_OUTBOX_KEY,
];

/**
 * Removes every per-person copy this browser holds (catalogue, profile, notes,
 * queued offline writes and the pages saved for offline use). Called on sign-out so the next person on the device
 * cannot see them, and so queued writes are never replayed into another account.
 */
export function clearDeviceCaches(): void {
  if (typeof window === "undefined") return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && DEVICE_CACHE_PREFIXES.some((prefix) => key.startsWith(prefix))) keys.push(key);
    }
    keys.forEach((key) => localStorage.removeItem(key));
  } catch {
    // Storage unavailable: nothing to clear.
  }
  // Pages and build files the service worker saved for offline use (public/sw.js).
  try {
    if ("caches" in window) {
      void caches
        .keys()
        .then((names) => Promise.all(names.filter((name) => name.startsWith("provisions-")).map((name) => caches.delete(name))))
        .catch(() => {});
    }
  } catch {
    // Cache Storage unavailable (some private modes): nothing to clear.
  }
}
