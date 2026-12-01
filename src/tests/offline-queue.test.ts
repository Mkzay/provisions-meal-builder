import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  attachRatingToQueuedLog,
  getOfflineOutbox,
  OfflineMutation,
  queueOfflineMutation,
  newItemId,
  replayTarget,
} from "@/lib/offline-storage";

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
    key: (i: number) => [...data.keys()][i] ?? null,
    get length() {
      return data.size;
    },
  };
}

describe("offline queue: edits, deletes and ratings", () => {
  beforeEach(() => {
    const storage = memoryStorage();
    vi.stubGlobal("window", { localStorage: storage });
    vi.stubGlobal("localStorage", storage);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("replays entries saved before this change as POSTs to their type's endpoint", () => {
    const old: OfflineMutation = { type: "leftovers", payload: { mealType: "Lunch" }, timestamp: 1 };
    expect(replayTarget(old)).toEqual({ url: "/api/notion/leftovers", method: "POST", body: { mealType: "Lunch" } });
  });

  it("replays an edit as a PATCH and a delete without a body", () => {
    queueOfflineMutation("supplies", { id: "7", available: false }, { method: "PATCH", url: "/api/notion/supplies" });
    queueOfflineMutation("supplies", {}, { method: "DELETE", url: "/api/notion/supplies?id=7" });
    const [edit, remove] = getOfflineOutbox();
    expect(replayTarget(edit)).toEqual({ url: "/api/notion/supplies", method: "PATCH", body: { id: "7", available: false } });
    expect(replayTarget(remove)).toEqual({ url: "/api/notion/supplies?id=7", method: "DELETE", body: undefined });
  });

  it("adds a rating to a meal that is still waiting to be sent", () => {
    const id = queueOfflineMutation("log", { date: "2026-11-17", mealType: "Dinner", source: "Built", hadLeftovers: false, owner: "A" });
    expect(id).toBeTruthy();
    expect(attachRatingToQueuedLog(id!, "Liked")).toBe(true);
    expect(getOfflineOutbox()[0].payload).toMatchObject({ mealType: "Dinner", rating: "Liked" });
  });

  it("reports when the meal has already been sent, so the rating is not silently lost", () => {
    expect(attachRatingToQueuedLog("q-gone", "Liked")).toBe(false);
  });

  it("never attaches a rating to a queued rating update or another type", () => {
    const patchId = queueOfflineMutation("log", { id: "12", rating: "Neutral" }, { method: "PATCH", url: "/api/notion/log" });
    const leftoverId = queueOfflineMutation("leftovers", { mealType: "Lunch" });
    expect(attachRatingToQueuedLog(patchId!, "Liked")).toBe(false);
    expect(attachRatingToQueuedLog(leftoverId!, "Liked")).toBe(false);
  });

  it("an item added offline and then edited and removed keeps one id the whole way", () => {
    const id = newItemId("ingredient");
    queueOfflineMutation("supplies", { id, kind: "ingredient", name: "Yam", mealTypes: ["Dinner"] });
    queueOfflineMutation("supplies", { id, kcalPer100g: 118 }, { method: "PATCH", url: "/api/notion/supplies" });
    queueOfflineMutation("supplies", {}, { method: "DELETE", url: `/api/notion/supplies?id=${id}` });
    const [add, edit, remove] = getOfflineOutbox().map(replayTarget);
    expect(add).toMatchObject({ method: "POST", body: { id } });
    expect(edit).toMatchObject({ method: "PATCH", body: { id } });
    expect(remove.url).toContain(encodeURIComponent(id).replace(/%2D/g, "-"));
  });
});
