import bcrypt from "bcryptjs";
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDatabaseUrl } from "../lib/db";
import { resolveLeftoverAction } from "../lib/flow-logic";
import { getDefaultGoalForOwner } from "../lib/profile-storage";
import { LeftoverDecision } from "../lib/types";

describe("Authentication, Database & Multi-Owner Support", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  describe("Database Connection URL Resolution", () => {
    it("resolves direct standard DATABASE_URL", () => {
      delete process.env.POSTGRES_URL;
      process.env.DATABASE_URL = "postgres://default_user:pass@ep-test.neon.tech/neondb";
      expect(getDatabaseUrl()).toBe("postgres://default_user:pass@ep-test.neon.tech/neondb");
    });

    it("resolves custom prefixed Vercel Postgres URLs (e.g. MEAL_BUILDER_POSTGRES_URL)", () => {
      delete process.env.POSTGRES_URL;
      delete process.env.DATABASE_URL;
      delete process.env.POSTGRES_PRISMA_URL;
      delete process.env.POSTGRES_URL_NON_POOLING;
      delete process.env.DATABASE_URL_UNPOOLED;

      process.env.MEAL_BUILDER_POSTGRES_URL = "postgresql://custom_user:pass@ep-custom.neon.tech/db";
      expect(getDatabaseUrl()).toBe("postgresql://custom_user:pass@ep-custom.neon.tech/db");
    });

    it("resolves arbitrary environment variables starting with postgresql://", () => {
      delete process.env.POSTGRES_URL;
      delete process.env.DATABASE_URL;
      delete process.env.POSTGRES_PRISMA_URL;
      delete process.env.POSTGRES_URL_NON_POOLING;
      delete process.env.DATABASE_URL_UNPOOLED;

      process.env.SOME_RANDOM_SECRET_VAR = "postgresql://random_user:pass@neon.tech/randomdb";
      expect(getDatabaseUrl()).toBe("postgresql://random_user:pass@neon.tech/randomdb");
    });

    it("returns null when no connection string is found", () => {
      delete process.env.POSTGRES_URL;
      delete process.env.DATABASE_URL;
      delete process.env.POSTGRES_PRISMA_URL;
      delete process.env.POSTGRES_URL_NON_POOLING;
      delete process.env.DATABASE_URL_UNPOOLED;

      for (const key of Object.keys(process.env)) {
        if (
          key.endsWith("_POSTGRES_URL") ||
          key.endsWith("_DATABASE_URL") ||
          process.env[key]?.startsWith("postgres://") ||
          process.env[key]?.startsWith("postgresql://")
        ) {
          delete process.env[key];
        }
      }

      expect(getDatabaseUrl()).toBeNull();
    });
  });

  describe("Password Hashing & Verification (bcryptjs)", () => {
    it("hashes and verifies passwords correctly", async () => {
      const password = "mySecretPassword123!";
      const hash = await bcrypt.hash(password, 10);

      expect(hash).not.toBe(password);
      expect(await bcrypt.compare(password, hash)).toBe(true);
      expect(await bcrypt.compare("wrongpassword", hash)).toBe(false);
    });
  });

  describe("Goal Defaults", () => {
    it("starts everyone on the same neutral goal (no person's goal lives in the source)", () => {
      expect(getDefaultGoalForOwner("Esther")).toBe("Eat healthier");
      expect(getDefaultGoalForOwner("Mkzay")).toBe("Eat healthier");
      expect(getDefaultGoalForOwner()).toBe("Eat healthier");
    });
  });

  describe("Owner-Aware Leftovers Resolution", () => {
    it("attaches the authenticated owner to newly created ready meal leftovers", () => {
      const decision: LeftoverDecision = {
        hadLeftovers: true,
        source: "Built",
        mealType: "Dinner",
        mainIngredient: "Rice",
        protein: "Chicken",
        owner: "Mkzay",
      };

      const result = resolveLeftoverAction(decision);
      expect(result.action).toBe("create_ready");
      expect(result.newReadyMeal?.owner).toBe("Mkzay");
    });
  });

  describe("Auth secret", () => {
    it("comes from the environment only, with no built-in fallback", async () => {
      delete process.env.AUTH_SECRET;
      delete process.env.NEXTAUTH_SECRET;
      vi.resetModules();
      const unset = await import("../auth.config");
      expect(unset.authConfig.secret).toBeUndefined();

      process.env.AUTH_SECRET = "value-from-the-environment";
      vi.resetModules();
      const set = await import("../auth.config");
      expect(set.authConfig.secret).toBe("value-from-the-environment");
    });

    it("has no secret-looking literal in the auth source files", () => {
      for (const file of ["src/auth.config.ts", "src/auth.ts", "src/middleware.ts"]) {
        const source = fs.readFileSync(path.resolve(process.cwd(), file), "utf-8");
        expect(source).not.toMatch(/["'`][A-Za-z0-9+/=_-]{32,}["'`]/);
      }
    });
  });
});
