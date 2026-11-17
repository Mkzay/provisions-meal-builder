import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  addClientWeightLog,
  deleteClientWeightLog,
  fetchClientProfile,
  fetchClientWeightLogs,
  getCurrentOwner,
  getDefaultGoalForOwner,
  hasProfilePromptBeenDismissed,
  saveClientProfile,
  setProfilePromptDismissed,
} from "../lib/profile-storage";

describe("Profile & Progress Client Logic (Notion API backed, zero localStorage)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe("Owner & Defaults", () => {
    it("has no built-in default owner", () => {
      expect(getCurrentOwner()).toBe("");
    });

    it("defaults the goal to 'Eat healthier' for everyone", () => {
      expect(getDefaultGoalForOwner("Esther")).toBe("Eat healthier");
      expect(getDefaultGoalForOwner("Victor")).toBe("Eat healthier");
    });
  });

  describe("Session-only Onboarding Prompt Dismissal", () => {
    it("tracks in-memory session dismissal without writing to localStorage", () => {
      setProfilePromptDismissed();
      expect(hasProfilePromptBeenDismissed()).toBe(true);
    });
  });

  describe("Client API Fetchers (calling server API routes)", () => {
    it("fetches profile from /api/notion/profile", async () => {
      const mockProfile = {
        id: "profile-1",
        owner: "Esther",
        goal: "Gain weight",
        height: 168,
      };

      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
        ok: true,
        json: async () => ({ profile: mockProfile }),
      } as Response);

      const profile = await fetchClientProfile("Esther");
      expect(globalThis.fetch).toHaveBeenCalledWith(
        "/api/notion/profile",
        expect.objectContaining({ cache: "no-store" })
      );
      expect(profile).toEqual(mockProfile);
    });

    it("saves profile via POST /api/notion/profile", async () => {
      const mockSaved = {
        owner: "Esther",
        goal: "Gain weight" as const,
        height: 168,
      };

      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
        ok: true,
        json: async () => ({ success: true, profile: mockSaved }),
      } as Response);

      const result = await saveClientProfile(mockSaved);
      expect(globalThis.fetch).toHaveBeenCalledWith(
        "/api/notion/profile",
        expect.objectContaining({
          method: "POST",
          headers: { "Content-Type": "application/json" },
        })
      );
      expect(result.success).toBe(true);
      expect(result.profile.goal).toBe("Gain weight");
    });

    it("fetches weight logs from /api/notion/progress-log", async () => {
      const mockLogs = [
        { id: "wt-1", owner: "Esther", date: "2026-09-12", weight: 58.5, unit: "kg" },
      ];

      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
        ok: true,
        json: async () => ({ logs: mockLogs }),
      } as Response);

      const logs = await fetchClientWeightLogs("Esther");
      expect(globalThis.fetch).toHaveBeenCalledWith("/api/notion/progress-log");
      expect(logs).toEqual(mockLogs);
    });

    it("adds weight log via POST /api/notion/progress-log", async () => {
      const mockEntry = {
        id: "wt-created-1",
        owner: "Esther",
        date: "2026-09-12",
        weight: 58.5,
        unit: "kg",
      };

      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
        ok: true,
        json: async () => ({ success: true, entry: mockEntry }),
      } as Response);

      const result = await addClientWeightLog({
        owner: "Esther",
        date: "2026-09-12",
        weight: 58.5,
      });

      expect(globalThis.fetch).toHaveBeenCalledWith(
        "/api/notion/progress-log",
        expect.objectContaining({
          method: "POST",
        })
      );
      expect(result.success).toBe(true);
      expect(result.entry.id).toBe("wt-created-1");
    });

    it("deletes weight log via DELETE /api/notion/progress-log", async () => {
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
        ok: true,
        json: async () => ({ success: true }),
      } as Response);

      const result = await deleteClientWeightLog("wt-to-delete");
      expect(globalThis.fetch).toHaveBeenCalledWith(
        "/api/notion/progress-log?id=wt-to-delete",
        expect.objectContaining({
          method: "DELETE",
        })
      );
      expect(result.success).toBe(true);
    });
  });
});
