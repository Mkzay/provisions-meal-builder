/**
 * A tiny toast store. Any hook or component can call showToast(); the <Toaster />
 * component renders whatever is in the store. Kept free of React so it can be
 * called from plain functions and tested without a DOM.
 */

export type ToastTone = "info" | "success" | "error";

export interface Toast {
  id: number;
  message: string;
  tone: ToastTone;
  actionLabel?: string;
}

export interface ToastOptions {
  message: string;
  tone?: ToastTone;
  /** Label for the single action button, for example "Undo". */
  actionLabel?: string;
  /** Runs when the person presses the action button. */
  onAction?: () => void;
  /** Runs when the toast goes away without the action being pressed. */
  onExpire?: () => void;
  durationMs?: number;
}

const MAX_VISIBLE = 3;
const DEFAULT_DURATION_MS = 5000;
const LONG_DURATION_MS = 7000;

type Entry = { toast: Toast; onAction?: () => void; onExpire?: () => void; timer?: ReturnType<typeof setTimeout> };

let entries: Entry[] = [];
let snapshot: Toast[] = [];
let nextId = 1;
const listeners = new Set<() => void>();

function publish() {
  snapshot = entries.map((e) => e.toast);
  listeners.forEach((listener) => listener());
}

function take(id: number): Entry | undefined {
  const entry = entries.find((e) => e.toast.id === id);
  if (!entry) return undefined;
  if (entry.timer) clearTimeout(entry.timer);
  entries = entries.filter((e) => e !== entry);
  return entry;
}

export function subscribeToasts(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getToasts(): Toast[] {
  return snapshot;
}

/** Removes a toast without running its action. Its onExpire callback runs. */
export function dismissToast(id: number): void {
  const entry = take(id);
  if (!entry) return;
  publish();
  entry.onExpire?.();
}

/** Runs a toast's action (for example Undo) and removes it. onExpire does not run. */
export function runToastAction(id: number): void {
  const entry = take(id);
  if (!entry) return;
  publish();
  entry.onAction?.();
}

/** Dismisses everything now. Used when the page is being closed so pending work is not lost. */
export function flushToasts(): void {
  [...entries].forEach((e) => dismissToast(e.toast.id));
}

export function showToast(options: ToastOptions): number {
  const tone = options.tone ?? "info";
  const hasCallbacks = !!(options.onAction || options.onExpire);

  // The same plain message twice in a row is noise: keep only the newest.
  if (!hasCallbacks) {
    entries
      .filter((e) => e.toast.message === options.message && !e.onAction && !e.onExpire)
      .forEach((e) => take(e.toast.id));
  }

  const id = nextId++;
  const entry: Entry = {
    toast: { id, message: options.message, tone, actionLabel: options.actionLabel },
    onAction: options.onAction,
    onExpire: options.onExpire,
  };
  const duration = options.durationMs ?? (tone === "error" || options.actionLabel ? LONG_DURATION_MS : DEFAULT_DURATION_MS);
  entry.timer = setTimeout(() => dismissToast(id), duration);
  entries = [...entries, entry];

  while (entries.length > MAX_VISIBLE) {
    const oldest = take(entries[0].toast.id);
    oldest?.onExpire?.();
  }

  publish();
  return id;
}
