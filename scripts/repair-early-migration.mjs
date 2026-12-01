// Undoes the parts of migration "owner-to-user-id-v1" that break the code on `master`,
// after it was applied early (2026-11-17) to the database named in .env.
//
//   node scripts/repair-early-migration.mjs           # report only, changes nothing
//   node scripts/repair-early-migration.mjs --apply   # make the repair
//
// The repair:
//   1. Puts back the primary key on meal_profiles(owner). master saves profiles with
//      ON CONFLICT (owner), which fails without it.
//   2. Deletes the migration's "applied" record, so the migration runs again when the
//      security-hardening branch is deployed and links any rows master creates meanwhile.
// It keeps the user_id values already set and the empty kcal columns: master ignores both.
// Nothing is deleted from any data table.
import fs from "node:fs";
import path from "node:path";
import { neon } from "@neondatabase/serverless";

const MIGRATION = "owner-to-user-id-v1";
const apply = process.argv.includes("--apply");

function loadEnv() {
  const envPath = path.resolve(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, "utf-8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
    if (!process.env[key]) process.env[key] = val;
  }
}

// Same order as src/lib/db.ts, so this repairs the database the app uses.
function getDatabaseUrl() {
  for (const key of ["POSTGRES_URL", "DATABASE_URL", "POSTGRES_PRISMA_URL", "POSTGRES_URL_NON_POOLING", "DATABASE_URL_UNPOOLED"]) {
    if (process.env[key]) return process.env[key];
  }
  for (const [key, value] of Object.entries(process.env)) {
    if (value && (key.endsWith("_POSTGRES_URL") || key.endsWith("_DATABASE_URL"))) return value;
  }
  for (const value of Object.values(process.env)) {
    if (value && (value.startsWith("postgres://") || value.startsWith("postgresql://"))) return value;
  }
  return null;
}

async function report(sql) {
  const [pk] = await sql`
    SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint
    WHERE conrelid = 'meal_profiles'::regclass AND contype = 'p'`;
  const [marker] = await sql`SELECT applied_at FROM schema_migrations WHERE id = ${MIGRATION}`;
  const dupes = await sql`
    SELECT owner, COUNT(*)::int AS n FROM meal_profiles GROUP BY owner HAVING COUNT(*) > 1`;
  const [nulls] = await sql`SELECT COUNT(*)::int AS n FROM meal_profiles WHERE owner IS NULL`;
  return { pk, marker, dupes, nullOwners: nulls.n };
}

function print(state) {
  console.log(`meal_profiles primary key: ${state.pk ? `${state.pk.conname} ${state.pk.def}` : "MISSING (master's profile saves fail)"}`);
  console.log(`Migration recorded as applied: ${state.marker ? `yes, at ${new Date(state.marker.applied_at).toISOString()}` : "no"}`);
  if (state.dupes.length) console.log(`Owner names with more than one profile: ${state.dupes.map((d) => `"${d.owner}" (${d.n})`).join(", ")}`);
  if (state.nullOwners) console.log(`Profiles with no owner name: ${state.nullOwners}`);
}

loadEnv();
const url = getDatabaseUrl();
if (!url) {
  console.error("No database URL found in the environment or .env.");
  process.exit(1);
}
const host = (() => { try { return new URL(url).host; } catch { return "(unreadable URL)"; } })();
console.log(`Database host: ${host}\n`);

const sql = neon(url);
const before = await report(sql);
print(before);

const needsKey = !before.pk;
const needsMarkerRemoved = Boolean(before.marker);
if (!needsKey && !needsMarkerRemoved) {
  console.log("\nNothing to repair.");
  process.exit(0);
}
if (needsKey && (before.dupes.length || before.nullOwners)) {
  console.error("\nThe primary key can't go back while owner names repeat or are empty. Fix those rows first. Nothing was changed.");
  process.exit(1);
}

console.log("\nRepair plan:");
if (needsKey) console.log("  - ALTER TABLE meal_profiles ADD PRIMARY KEY (owner)");
if (needsMarkerRemoved) console.log(`  - DELETE FROM schema_migrations WHERE id = '${MIGRATION}'`);

if (!apply) {
  console.log("\nReport only. Run again with --apply to make these changes.");
  process.exit(0);
}

const steps = [];
if (needsKey) steps.push(sql`ALTER TABLE meal_profiles ADD PRIMARY KEY (owner)`);
if (needsMarkerRemoved) steps.push(sql`DELETE FROM schema_migrations WHERE id = ${MIGRATION}`);
await sql.transaction(steps);

console.log("\nApplied. Now:");
print(await report(sql));
