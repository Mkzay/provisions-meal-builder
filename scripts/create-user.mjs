import fs from "node:fs";
import path from "node:path";
import { neon } from "@neondatabase/serverless";
import bcrypt from "bcryptjs";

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

const MIN_PASSWORD_LENGTH = 12;

async function main() {
  const args = process.argv.slice(2);
  const resetPassword = args.includes("--reset-password");
  const positional = args.filter((a) => !a.startsWith("--"));

  if (positional.length < 3) {
    console.log("Usage: node scripts/create-user.mjs <username> <password> <owner_name> [--reset-password]");
    console.log("  Creates a new account. It refuses to touch an existing username or reuse an owner name.");
    console.log("  --reset-password  changes the password of an existing username (owner name is left alone).");
    console.log("  Tip: pass '-' as the password to read it from the NEW_USER_PASSWORD environment variable,");
    console.log("  which keeps it out of your shell history.");
    process.exit(1);
  }

  const username = positional[0].trim();
  const password = positional[1] === "-" ? process.env.NEW_USER_PASSWORD || "" : positional[1];
  const ownerName = positional[2].trim();

  if (!username || !ownerName) {
    console.error("Error: username and owner name cannot be empty.");
    process.exit(1);
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    console.error(`Error: password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
    process.exit(1);
  }

  const url = getDatabaseUrl();
  if (!url) {
    console.error("Error: No Postgres connection URL found in environment or .env file.");
    process.exit(1);
  }

  const passwordHash = bcrypt.hashSync(password, 12);
  const sql = neon(url);

  await sql`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      owner_name TEXT NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
  `;

  const existing = await sql`
    SELECT id, username, owner_name FROM users WHERE LOWER(username) = LOWER(${username}) LIMIT 1;
  `;

  if (resetPassword) {
    if (existing.length === 0) {
      console.error(`Error: no account with username '${username}'.`);
      process.exit(1);
    }
    await sql`UPDATE users SET password_hash = ${passwordHash} WHERE id = ${existing[0].id};`;
    console.log(`Password updated for '${existing[0].username}' (owner: ${existing[0].owner_name}).`);
    return;
  }

  if (existing.length > 0) {
    console.error(`Error: username '${username}' already exists. Use --reset-password to change its password.`);
    process.exit(1);
  }

  // Data is keyed on the account id, so a shared owner name is not a privacy risk any more.
  // It is still refused: the name is what people see on screen, and until the user-id
  // migration has run on this database, rows are matched to accounts by this name.
  const sameOwner = await sql`
    SELECT username FROM users WHERE LOWER(TRIM(owner_name)) = LOWER(${ownerName}) LIMIT 1;
  `;
  if (sameOwner.length > 0) {
    console.error(
      `Error: owner name '${ownerName}' is already used by account '${sameOwner[0].username}'. ` +
        "Pick a different owner name so the two accounts cannot be confused."
    );
    process.exit(1);
  }

  const rows = await sql`
    INSERT INTO users (username, password_hash, owner_name)
    VALUES (${username}, ${passwordHash}, ${ownerName})
    RETURNING id, username, owner_name, created_at;
  `;

  console.log("User created:");
  console.log(rows[0]);
}

main().catch((err) => {
  console.error("Failed to create user:", err instanceof Error ? err.message : err);
  process.exit(1);
});
