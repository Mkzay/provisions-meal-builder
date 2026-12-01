import { describe, expect, it } from "vitest";
import { OfflineMutation, replayOfflineMutations } from "@/lib/offline-storage";

describe("offline mutation replay", () => {
  it("keeps the first failed mutation and later mutations queued in order", async () => {
    const second: OfflineMutation = {
      type: "supplies",
      payload: { kind: "ingredient", name: "Beans", mealTypes: ["Lunch"] },
      timestamp: 2,
    };
    const entries: OfflineMutation[] = [
      { type: "supplies", payload: { kind: "ingredient", name: "Rice", mealTypes: ["Lunch"] }, timestamp: 1 },
      second,
    ];
    const remaining = await replayOfflineMutations(entries, async (entry) => entry.timestamp === 1);
    expect(remaining).toEqual([second]);
  });
});
