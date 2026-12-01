/**
 * Small fixed-window counter held in server memory.
 *
 * It is per server instance, so on serverless hosting it is a best-effort brake
 * (it stops loops and refresh storms), not a hard guarantee. The hard spending
 * limit lives on the provider key.
 */
export interface FixedWindowLimiter {
  /** True when the key has used up its allowance for the current window. */
  isBlocked(key: string): boolean;
  /** Counts one use. Returns false when the key was already over its allowance. */
  consume(key: string): boolean;
  reset(key: string): void;
}

const MAX_TRACKED_KEYS = 5000;

export function createFixedWindowLimiter(
  max: number,
  windowMs: number,
  now: () => number = Date.now
): FixedWindowLimiter {
  const windows = new Map<string, { count: number; startedAt: number }>();

  const current = (key: string) => {
    const entry = windows.get(key);
    if (!entry) return undefined;
    if (now() - entry.startedAt >= windowMs) {
      windows.delete(key);
      return undefined;
    }
    return entry;
  };

  return {
    isBlocked(key) {
      const entry = current(key);
      return Boolean(entry && entry.count >= max);
    },
    consume(key) {
      const entry = current(key);
      if (!entry) {
        if (windows.size >= MAX_TRACKED_KEYS) {
          const oldest = windows.keys().next().value;
          if (oldest !== undefined) windows.delete(oldest);
        }
        windows.set(key, { count: 1, startedAt: now() });
        return true;
      }
      if (entry.count >= max) return false;
      entry.count += 1;
      return true;
    },
    reset(key) {
      windows.delete(key);
    },
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Daily allowance of AI calls (note + dish title) per signed-in owner. */
export const aiDailyLimiter = createFixedWindowLimiter(60, DAY_MS);

/** Failed sign-in attempts per username before a 15 minute pause. */
export const loginFailureLimiter = createFixedWindowLimiter(5, 15 * 60 * 1000);

/** Calorie lookups per signed-in account per hour (each may call USDA FoodData Central). */
export const foodLookupLimiter = createFixedWindowLimiter(40, 60 * 60 * 1000);

/** "Fill in calories" batches per account per hour. Each batch looks up a few items. */
export const foodBatchLimiter = createFixedWindowLimiter(20, 60 * 60 * 1000);
