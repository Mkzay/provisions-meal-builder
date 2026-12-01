import { MealProfile, UserGoal, WeightLogEntry } from "./types";
import { showToast } from "./toast";

/**
 * Fallback instance owner name when no authenticated session owner is specified.
 */
export function getCurrentOwner(): string {
  return "";
}

/**
 * Starting goal shown before someone has saved a profile. The same for everyone:
 * no person's goal is written into the source. Editable anytime.
 */
export function getDefaultGoalForOwner(_owner?: string): UserGoal {
  return "Eat healthier";
}

// In-memory transient flag for soft onboarding banner dismissal during active session
let sessionPromptDismissed = false;

export function hasProfilePromptBeenDismissed(_owner?: string): boolean {
  return sessionPromptDismissed;
}

export function setProfilePromptDismissed(_owner?: string): void {
  sessionPromptDismissed = true;
}

const PROFILE_CACHE_PREFIX = "provisions_profile_cache_v2_";

export function getClientProfileCached(owner?: string): MealProfile | null {
  if (typeof window === "undefined") return null;
  const targetOwner = (owner || getCurrentOwner()).trim().toLowerCase();
  try {
    const raw = localStorage.getItem(`${PROFILE_CACHE_PREFIX}${targetOwner}`);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function setClientProfileCached(profile: MealProfile): void {
  if (typeof window === "undefined") return;
  const targetOwner = (profile.owner || getCurrentOwner()).trim().toLowerCase();
  try {
    localStorage.setItem(`${PROFILE_CACHE_PREFIX}${targetOwner}`, JSON.stringify(profile));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Client-side API fetchers (calling Notion API routes with local cache fallback)
 */
export async function fetchClientProfile(owner?: string): Promise<MealProfile | null> {
  const targetOwner = owner || getCurrentOwner();
  const cached = getClientProfileCached(targetOwner);

  try {
    const res = await fetch("/api/notion/profile", {
      cache: "no-store",
      headers: {
        "Cache-Control": "no-cache",
      },
    });
    if (!res.ok) return cached;
    const data = await res.json();
    if (data.profile) {
      setClientProfileCached(data.profile);
      return data.profile;
    }
    return cached || null;
  } catch {
    console.error("Failed to fetch profile, using cached copy");
    return cached;
  }
}

export async function saveClientProfile(profile: {
  owner?: string;
  goal: UserGoal;
  height?: number;
  weight?: number;
  nutrientPriorities?: import("./types").NutrientTag[];
  mealsPerDay?: number;
}): Promise<{ success: boolean; profile: MealProfile }> {
  const targetOwner = profile.owner || getCurrentOwner();
  const optimisticProfile: MealProfile = {
    owner: targetOwner,
    goal: profile.goal,
    height: profile.height,
    weight: profile.weight,
    nutrientPriorities: profile.nutrientPriorities,
    mealsPerDay: profile.mealsPerDay,
    updatedAt: new Date().toISOString(),
  };

  // 1. Immediately persist to synchronous local storage so it NEVER disappears on modal close
  setClientProfileCached(optimisticProfile);
  setProfilePromptDismissed();

  try {
    const res = await fetch("/api/notion/profile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        goal: profile.goal,
        height: profile.height,
        weight: profile.weight,
        nutrientPriorities: profile.nutrientPriorities,
        mealsPerDay: profile.mealsPerDay,
      }),
    });

    if (!res.ok) {
      throw new Error(`HTTP error ${res.status}`);
    }

    const data = await res.json();
    if (data.profile) {
      setClientProfileCached(data.profile);
    }
    return { success: true, profile: data.profile || optimisticProfile };
  } catch {
    console.error("Failed to save profile to the server");
    showToast({ tone: "error", message: "Your profile is saved on this device, but not to your account yet. Try saving again later." });
    return {
      success: true,
      profile: optimisticProfile,
    };
  }
}

export async function fetchClientWeightLogs(_owner?: string): Promise<WeightLogEntry[]> {
  try {
    const res = await fetch("/api/notion/progress-log");
    if (!res.ok) return [];
    const data = await res.json();
    return data.logs || [];
  } catch (err) {
    console.error("Failed to fetch client weight logs:", err);
    return [];
  }
}

export async function addClientWeightLog(input: {
  owner?: string;
  date: string;
  weight: number;
  unit?: "kg" | "lbs";
}): Promise<{ success: boolean; entry: WeightLogEntry }> {
  const targetOwner = input.owner || getCurrentOwner();
  const activeUnit = input.unit === "lbs" ? "lbs" : "kg";
  try {
    const res = await fetch("/api/notion/progress-log", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        date: input.date,
        weight: input.weight,
        unit: activeUnit,
      }),
    });

    if (!res.ok) {
      throw new Error(`HTTP error ${res.status}`);
    }

    const result = await res.json();
    // Also sync weight to locally cached profile
    const cached = getClientProfileCached(targetOwner);
    if (cached) {
      setClientProfileCached({ ...cached, weight: input.weight });
    }

    return result;
  } catch (err) {
    console.error("Failed to add client weight log:", err);
    return {
      success: false,
      entry: {
        id: `err-${Date.now()}`,
        owner: targetOwner,
        date: input.date,
        weight: input.weight,
        unit: activeUnit,
      },
    };
  }
}

export async function deleteClientWeightLog(id: string): Promise<{ success: boolean }> {
  try {
    const res = await fetch(`/api/notion/progress-log?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });

    if (!res.ok) {
      throw new Error(`HTTP error ${res.status}`);
    }

    return await res.json();
  } catch (err) {
    console.error("Failed to delete client weight log:", err);
    return { success: false };
  }
}
