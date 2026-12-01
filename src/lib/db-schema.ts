import { getSql } from "./db";

const OWNER_TO_USER_ID_MIGRATION = "owner-to-user-id-v1";

let schemaReady: Promise<void> | null = null;

/**
 * Makes sure the tables exist and the one-time data migrations have run.
 * Memoised per server instance, and each step is a single round trip.
 */
export function ensureSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = initDatabaseSchema().catch((error) => {
      schemaReady = null;
      throw error;
    });
  }
  return schemaReady;
}

/**
 * Creates the tables if they are missing, then links existing rows to accounts.
 * Idempotent: safe to run on every cold start.
 *
 * Every data table carries `user_id` (users.id). All queries filter on it.
 * The `owner` text column is kept as a display label and for history.
 */
export async function initDatabaseSchema(): Promise<void> {
  const sql = getSql();
  if (!sql) {
    console.warn("Postgres database URL not configured. Skipping schema initialization.");
    return;
  }

  await sql.transaction([
    sql`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        username TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        owner_name TEXT NOT NULL,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )`,
    sql`
      CREATE TABLE IF NOT EXISTS pantry_ingredients (
        id TEXT PRIMARY KEY,
        owner TEXT NOT NULL,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        available BOOLEAN DEFAULT TRUE,
        meal_types TEXT[] DEFAULT '{}',
        nutrient_tags TEXT[] DEFAULT '{}',
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )`,
    sql`
      CREATE TABLE IF NOT EXISTS ready_meals (
        id TEXT PRIMARY KEY,
        owner TEXT NOT NULL,
        name TEXT NOT NULL,
        available BOOLEAN DEFAULT TRUE,
        meal_types TEXT[] DEFAULT '{}',
        nutrient_tags TEXT[] DEFAULT '{}',
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )`,
    sql`
      CREATE TABLE IF NOT EXISTS meal_profiles (
        owner TEXT PRIMARY KEY,
        goal TEXT NOT NULL,
        height NUMERIC,
        weight NUMERIC,
        nutrient_priorities TEXT[] DEFAULT '{}',
        meals_per_day INT DEFAULT 3,
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )`,
    sql`
      CREATE TABLE IF NOT EXISTS weight_logs (
        id SERIAL PRIMARY KEY,
        owner TEXT NOT NULL,
        weight NUMERIC NOT NULL,
        date DATE NOT NULL,
        unit TEXT DEFAULT 'kg',
        created_at TIMESTAMPTZ DEFAULT NOW()
      )`,
    sql`
      CREATE TABLE IF NOT EXISTS saved_recipes (
        id TEXT PRIMARY KEY,
        owner TEXT NOT NULL,
        name TEXT NOT NULL,
        meal_types TEXT[] DEFAULT '{}',
        main_ingredient_id TEXT,
        main_ingredient_name TEXT,
        protein_ids TEXT[] DEFAULT '{}',
        protein_names TEXT[] DEFAULT '{}',
        supplementary_ids TEXT[] DEFAULT '{}',
        supplementary_names TEXT[] DEFAULT '{}',
        source_url TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )`,
    sql`
      CREATE TABLE IF NOT EXISTS meal_logs (
        id SERIAL PRIMARY KEY,
        owner TEXT NOT NULL,
        meal_name TEXT NOT NULL,
        meal_type TEXT NOT NULL,
        source TEXT NOT NULL,
        main_ingredient TEXT,
        protein TEXT,
        supplementary TEXT,
        ready_meal TEXT,
        date DATE DEFAULT CURRENT_DATE,
        had_leftovers BOOLEAN DEFAULT FALSE,
        rating TEXT,
        logged_at TIMESTAMPTZ DEFAULT NOW()
      )`,
    sql`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ DEFAULT NOW()
      )`,
    sql`ALTER TABLE pantry_ingredients ADD COLUMN IF NOT EXISTS user_id INTEGER`,
    sql`ALTER TABLE ready_meals ADD COLUMN IF NOT EXISTS user_id INTEGER`,
    sql`ALTER TABLE meal_profiles ADD COLUMN IF NOT EXISTS user_id INTEGER`,
    sql`ALTER TABLE weight_logs ADD COLUMN IF NOT EXISTS user_id INTEGER`,
    sql`ALTER TABLE saved_recipes ADD COLUMN IF NOT EXISTS user_id INTEGER`,
    sql`ALTER TABLE meal_logs ADD COLUMN IF NOT EXISTS user_id INTEGER`,
    sql`ALTER TABLE pantry_ingredients ADD COLUMN IF NOT EXISTS kcal_per_100g NUMERIC`,
    sql`ALTER TABLE pantry_ingredients ADD COLUMN IF NOT EXISTS kcal_source TEXT`,
    sql`ALTER TABLE ready_meals ADD COLUMN IF NOT EXISTS kcal_per_100g NUMERIC`,
    sql`ALTER TABLE ready_meals ADD COLUMN IF NOT EXISTS kcal_source TEXT`,
    sql`CREATE INDEX IF NOT EXISTS idx_pantry_user ON pantry_ingredients(user_id)`,
    sql`CREATE INDEX IF NOT EXISTS idx_ready_meals_user ON ready_meals(user_id)`,
    sql`CREATE INDEX IF NOT EXISTS idx_weight_logs_user ON weight_logs(user_id)`,
    sql`CREATE INDEX IF NOT EXISTS idx_saved_recipes_user ON saved_recipes(user_id)`,
    sql`CREATE INDEX IF NOT EXISTS idx_meal_logs_user ON meal_logs(user_id)`,
  ]);

  const applied = await sql`SELECT 1 FROM schema_migrations WHERE id = ${OWNER_TO_USER_ID_MIGRATION} LIMIT 1`;
  if (applied.length > 0) return;

  // One-time backfill: link each existing row to the account whose owner name it carries.
  // A row is linked only when exactly one account has that owner name. Rows whose owner
  // name matches no account, or more than one, stay unlinked (user_id NULL): nobody can
  // read them through the app, and nothing is deleted. `npm run db:check-user-ids` lists them.
  await sql.transaction([
    sql`
      UPDATE pantry_ingredients t SET user_id = u.id FROM users u
      WHERE t.user_id IS NULL AND LOWER(TRIM(t.owner)) = LOWER(TRIM(u.owner_name))
        AND (SELECT COUNT(*) FROM users x WHERE LOWER(TRIM(x.owner_name)) = LOWER(TRIM(u.owner_name))) = 1`,
    sql`
      UPDATE ready_meals t SET user_id = u.id FROM users u
      WHERE t.user_id IS NULL AND LOWER(TRIM(t.owner)) = LOWER(TRIM(u.owner_name))
        AND (SELECT COUNT(*) FROM users x WHERE LOWER(TRIM(x.owner_name)) = LOWER(TRIM(u.owner_name))) = 1`,
    sql`
      UPDATE weight_logs t SET user_id = u.id FROM users u
      WHERE t.user_id IS NULL AND LOWER(TRIM(t.owner)) = LOWER(TRIM(u.owner_name))
        AND (SELECT COUNT(*) FROM users x WHERE LOWER(TRIM(x.owner_name)) = LOWER(TRIM(u.owner_name))) = 1`,
    sql`
      UPDATE saved_recipes t SET user_id = u.id FROM users u
      WHERE t.user_id IS NULL AND LOWER(TRIM(t.owner)) = LOWER(TRIM(u.owner_name))
        AND (SELECT COUNT(*) FROM users x WHERE LOWER(TRIM(x.owner_name)) = LOWER(TRIM(u.owner_name))) = 1`,
    sql`
      UPDATE meal_logs t SET user_id = u.id FROM users u
      WHERE t.user_id IS NULL AND LOWER(TRIM(t.owner)) = LOWER(TRIM(u.owner_name))
        AND (SELECT COUNT(*) FROM users x WHERE LOWER(TRIM(x.owner_name)) = LOWER(TRIM(u.owner_name))) = 1`,
    // One profile per account: if the same name was saved with different casing, the newest wins.
    sql`
      UPDATE meal_profiles t SET user_id = u.id FROM users u
      WHERE t.user_id IS NULL AND LOWER(TRIM(t.owner)) = LOWER(TRIM(u.owner_name))
        AND (SELECT COUNT(*) FROM users x WHERE LOWER(TRIM(x.owner_name)) = LOWER(TRIM(u.owner_name))) = 1
        AND t.owner = (
          SELECT p.owner FROM meal_profiles p
          WHERE LOWER(TRIM(p.owner)) = LOWER(TRIM(u.owner_name))
          ORDER BY p.updated_at DESC NULLS LAST, p.owner
          LIMIT 1
        )`,
    // The profile is now keyed on the account, so the owner label no longer has to be unique.
    sql`ALTER TABLE meal_profiles DROP CONSTRAINT IF EXISTS meal_profiles_pkey`,
    sql`CREATE UNIQUE INDEX IF NOT EXISTS idx_meal_profiles_user ON meal_profiles(user_id)`,
    sql`INSERT INTO schema_migrations (id) VALUES (${OWNER_TO_USER_ID_MIGRATION}) ON CONFLICT (id) DO NOTHING`,
  ]);
}
