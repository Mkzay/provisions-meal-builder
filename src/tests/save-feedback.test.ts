import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { canRetryLater, restoreAt, sendJson } from "@/lib/api-client";
import { dismissToast, flushToasts, getToasts, runToastAction, showToast } from "@/lib/toast";

function respond(status: number, body?: unknown) {
  return new Response(body === undefined ? null : JSON.stringify(body), { status });
}

describe("sendJson tells a saved change apart from a failed one", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("returns the body when the server accepts the change", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => respond(200, { id: "abc" })));
    expect(await sendJson("/x", "POST", { a: 1 })).toEqual({ ok: true, data: { id: "abc" } });
  });

  it("treats an empty success body as a success", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => respond(200)));
    expect(await sendJson("/x", "DELETE")).toEqual({ ok: true, data: null });
  });

  it("reports a network failure as offline", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    expect(await sendJson("/x", "POST", {})).toEqual({ ok: false, reason: "offline" });
  });

  it.each([
    [500, "server"],
    [503, "server"],
    [429, "server"],
    [401, "auth"],
    [403, "auth"],
    [400, "rejected"],
    [404, "rejected"],
  ])("reports HTTP %i as %s instead of success", async (status, reason) => {
    vi.stubGlobal("fetch", vi.fn(async () => respond(status, { error: "no" })));
    expect(await sendJson("/x", "PATCH", {})).toEqual({ ok: false, reason });
  });

  it("only queues failures that could succeed later", () => {
    expect(canRetryLater("offline")).toBe(true);
    expect(canRetryLater("server")).toBe(true);
    expect(canRetryLater("auth")).toBe(false);
    expect(canRetryLater("rejected")).toBe(false);
  });
});

describe("restoreAt puts deleted items back", () => {
  const list = [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }];

  it("restores several items to their original positions", () => {
    const removed = [{ item: list[1], index: 1 }, { item: list[3], index: 3 }];
    expect(restoreAt([list[0], list[2]], removed)).toEqual(list);
  });

  it("does not duplicate an item that is already back", () => {
    expect(restoreAt(list, [{ item: list[1], index: 1 }])).toEqual(list);
  });

  it("appends when the list has shrunk since the delete", () => {
    expect(restoreAt([], [{ item: list[2], index: 2 }])).toEqual([list[2]]);
  });
});

describe("toast store", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    flushToasts();
    vi.useRealTimers();
  });

  it("shows a toast and removes it after its time is up", () => {
    showToast({ message: "Saved" });
    expect(getToasts().map((t) => t.message)).toEqual(["Saved"]);
    vi.advanceTimersByTime(5000);
    expect(getToasts()).toEqual([]);
  });

  it("Undo runs the action and never the delete", () => {
    const onAction = vi.fn();
    const onExpire = vi.fn();
    const id = showToast({ message: "Rice removed", actionLabel: "Undo", onAction, onExpire });
    runToastAction(id);
    vi.advanceTimersByTime(60000);
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onExpire).not.toHaveBeenCalled();
  });

  it("commits the delete exactly once when the Undo window closes", () => {
    const onExpire = vi.fn();
    const id = showToast({ message: "Rice removed", actionLabel: "Undo", onExpire });
    vi.advanceTimersByTime(7000);
    dismissToast(id);
    expect(onExpire).toHaveBeenCalledTimes(1);
  });

  it("commits pending deletes when the page is closing", () => {
    const onExpire = vi.fn();
    showToast({ message: "Rice removed", actionLabel: "Undo", onExpire });
    flushToasts();
    expect(onExpire).toHaveBeenCalledTimes(1);
    expect(getToasts()).toEqual([]);
  });

  it("commits the oldest pending delete when it is pushed off screen", () => {
    const first = vi.fn();
    showToast({ message: "A removed", actionLabel: "Undo", onExpire: first });
    showToast({ message: "B removed", actionLabel: "Undo", onExpire: vi.fn() });
    showToast({ message: "C removed", actionLabel: "Undo", onExpire: vi.fn() });
    showToast({ message: "D removed", actionLabel: "Undo", onExpire: vi.fn() });
    expect(first).toHaveBeenCalledTimes(1);
    expect(getToasts().map((t) => t.message)).toEqual(["B removed", "C removed", "D removed"]);
  });

  it("does not stack the same plain message", () => {
    showToast({ message: "You seem to be offline." });
    showToast({ message: "You seem to be offline." });
    expect(getToasts()).toHaveLength(1);
  });
});

describe("no save path swallows a failure", () => {
  it("the data hooks contain no empty catch blocks", async () => {
    const { readFileSync } = await import("node:fs");
    for (const file of ["src/lib/useMealBuilder.ts", "src/lib/useSavedRecipes.ts"]) {
      const source = readFileSync(file, "utf8");
      expect(source, file).not.toMatch(/catch\s*(\([^)]*\))?\s*\{\s*\}/);
      expect(source, file).not.toMatch(/\.catch\(\(\)\s*=>\s*\{\s*\}\)/);
    }
  });
});

describe("one shared dialog shell", () => {
  it("no component builds its own dialog wrapper", async () => {
    const { readdirSync, readFileSync } = await import("node:fs");
    const offenders = readdirSync("src/components")
      .filter((f) => f.endsWith(".tsx") && f !== "ModalShell.tsx")
      .filter((f) => /role="dialog"|aria-modal/.test(readFileSync(`src/components/${f}`, "utf8")));
    expect(offenders).toEqual([]);
  });

  it("dismisses a sheet on a long or fast downward drag only", async () => {
    const { shouldDismissDrag } = await import("@/components/ModalShell");
    expect(shouldDismissDrag(40, 100)).toBe(false);
    expect(shouldDismissDrag(-200, -900)).toBe(false);
    expect(shouldDismissDrag(150, 0)).toBe(true);
    expect(shouldDismissDrag(30, 900)).toBe(true);
  });
});
