import fs from "node:fs";
import path from "node:path";
import { neon } from "@neondatabase/serverless";

// Load .env if present
function loadEnv() {
  const envPath = path.resolve(process.cwd(), ".env");
  if (fs.existsSync(envPath)) {
    const lines = fs.readFileSync(envPath, "utf-8").split("\n");
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eqIdx = trimmed.indexOf("=");
      if (eqIdx > 0) {
        const key = trimmed.slice(0, eqIdx).trim();
        let val = trimmed.slice(eqIdx + 1).trim();
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
          val = val.slice(1, -1);
        }
        if (!process.env[key]) {
          process.env[key] = val;
        }
      }
    }
  }
}

loadEnv();

function getDatabaseUrl() {
  if (process.env.POSTGRES_URL) return process.env.POSTGRES_URL;
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  if (process.env.POSTGRES_PRISMA_URL) return process.env.POSTGRES_PRISMA_URL;
  if (process.env.POSTGRES_URL_NON_POOLING) return process.env.POSTGRES_URL_NON_POOLING;
  if (process.env.DATABASE_URL_UNPOOLED) return process.env.DATABASE_URL_UNPOOLED;

  for (const [key, value] of Object.entries(process.env)) {
    if (!value) continue;
    if (key.endsWith("_POSTGRES_URL") || key.endsWith("_DATABASE_URL")) {
      return value;
    }
  }

  for (const [key, value] of Object.entries(process.env)) {
    if (!value) continue;
    if (value.startsWith("postgres://") || value.startsWith("postgresql://")) {
      return value;
    }
  }

  return null;
}

const TABLES = ["pantry_ingredients", "ready_meals", "meal_profiles", "weight_logs", "saved_recipes", "meal_logs"];

// Read-only report for the owner-name to user-id migration. Changes nothing.
// Run it against a Neon branch (or production) BEFORE deploying, to see which rows
// will be linked to an account and which will be left unlinked.
async function main() {
  const url = getDatabaseUrl();
  if (!url) {
    console.error("Error: No Postgres connection URL found in environment or .env file.");
    process.exit(1);
  }
  const sql = neon(url);

  const users = await sql`SELECT id, username, owner_name FROM users ORDER BY id`;
  console.log(`Accounts: ${users.length}`);
  for (const u of users) console.log(`  #${u.id}  ${u.username}  (owner name: ${u.owner_name})`);

  const shared = await sql`
    SELECT LOWER(TRIM(owner_name)) AS owner_key, array_agg(username ORDER BY id) AS usernames
    FROM users GROUP BY 1 HAVING COUNT(*) > 1`;
  if (shared.length > 0) {
    console.log("\nOwner names used by more than one account (their existing rows will NOT be linked automatically):");
    for (const s of shared) console.log(`  "${s.owner_key}": ${s.usernames.join(", ")}`);
  } else {
    console.log("\nNo owner name is shared between accounts.");
  }

  const migrated = await sql`SELECT to_regclass('schema_migrations') IS NOT NULL AS present`;
  const done = migrated[0].present
    ? (await sql`SELECT 1 FROM schema_migrations WHERE id = 'owner-to-user-id-v1'`).length > 0
    : false;
  console.log(`\nMigration already applied: ${done ? "yes" : "no"}`);

  let unlinkedTotal = 0;
  for (const table of TABLES) {
    const exists = await sql.query(`SELECT to_regclass('${table}') IS NOT NULL AS present`);
    if (!exists[0].present) {
      console.log(`\n${table}: table does not exist yet`);
      continue;
    }
    const hasColumn = await sql.query(
      "SELECT 1 FROM information_schema.columns WHERE table_name = $1 AND column_name = 'user_id'",
      [table]
    );
    const linkedExpr = hasColumn.length > 0 ? "t.user_id IS NOT NULL" : "FALSE";
    const rows = await sql.query(`
      SELECT t.owner,
             COUNT(*)::int AS rows,
             COUNT(*) FILTER (WHERE ${linkedExpr})::int AS linked,
             (SELECT COUNT(*)::int FROM users u WHERE LOWER(TRIM(u.owner_name)) = LOWER(TRIM(t.owner))) AS accounts
      FROM ${table} t GROUP BY t.owner ORDER BY t.owner`);
    console.log(`\n${table}:`);
    if (rows.length === 0) console.log("  (empty)");
    for (const r of rows) {
      let status;
      if (r.linked === r.rows) status = "linked";
      else if (done) status = "UNLINKED (invisible in the app)";
      else if (r.accounts === 1) status = "will be linked";
      else if (r.accounts === 0) status = "WILL STAY UNLINKED: no account has this owner name";
      else status = "WILL STAY UNLINKED: more than one account has this owner name";
      if (status.includes("UNLINKED")) unlinkedTotal += r.rows - r.linked;
      console.log(`  owner "${r.owner}": ${r.rows} row(s), ${status}`);
    }
  }

  console.log(
    unlinkedTotal === 0
      ? "\nEvery row is linked or will be linked. Nothing needs manual attention."
      : `\n${unlinkedTotal} row(s) need a decision. They are kept in the database but no account can see them. ` +
          "To assign them, set user_id on those rows by hand once you know which account they belong to."
  );
}

main().catch((err) => {
  console.error("Report failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
