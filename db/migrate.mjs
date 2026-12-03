#!/usr/bin/env node
/**
 * Forward-only PostgreSQL migration runner for JobPilot.
 * Usage:
 *   node --env-file=pipeline/.env db/migrate.mjs up
 *   node --env-file=pipeline/.env db/migrate.mjs status
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const { Client } = pg;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.join(__dirname, "migrations");

/**
 * Resolve the PostgreSQL connection string, preferring the direct URL for DDL.
 * Never logs or exposes the connection string value.
 */
function getConnectionString() {
  const url = process.env.DATABASE_URL_DIRECT || process.env.DATABASE_URL;
  if (!url || !url.trim()) {
    throw new Error(
      "Missing DATABASE_URL_DIRECT or DATABASE_URL environment variable.",
    );
  }
  return url.trim();
}

/**
 * List sorted .sql migration filenames from db/migrations.
 */
function listMigrationFiles() {
  return readdirSync(MIGRATIONS_DIR)
    .filter((name) => name.endsWith(".sql"))
    .sort((a, b) => a.localeCompare(b, "en"));
}

/**
 * Ensure the schema_migrations tracking table exists.
 */
async function ensureMigrationsTable(client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    );
  `);
}

/**
 * Fetch already-applied migration versions mapped to their applied timestamp.
 */
async function getAppliedMigrations(client) {
  const res = await client.query(
    "SELECT version, applied_at FROM schema_migrations ORDER BY version ASC;",
  );
  return new Map(res.rows.map((row) => [row.version, row.applied_at]));
}

/**
 * Apply all unapplied SQL migrations inside individual transactions.
 */
async function runUp(client) {
  await ensureMigrationsTable(client);
  const files = listMigrationFiles();
  const applied = await getAppliedMigrations(client);
  const pending = files.filter((file) => !applied.has(file));

  if (pending.length === 0) {
    console.log(
      `nothing to apply (${applied.size} migrations already applied)`,
    );
    return;
  }

  for (const file of pending) {
    const sql = readFileSync(path.join(MIGRATIONS_DIR, file), "utf8");
    await client.query("BEGIN");
    try {
      await client.query(sql);
      await client.query(
        "INSERT INTO schema_migrations (version) VALUES ($1);",
        [file],
      );
      await client.query("COMMIT");
      console.log(`applied ${file}`);
    } catch (err) {
      await client.query("ROLLBACK");
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(`Migration failed on ${file}: ${msg}`);
    }
  }
}

/**
 * Print applied and pending migration status.
 */
async function runStatus(client) {
  await ensureMigrationsTable(client);
  const files = listMigrationFiles();
  const applied = await getAppliedMigrations(client);

  if (files.length === 0) {
    console.log("no migration files found");
    return;
  }

  for (const file of files) {
    const appliedAt = applied.get(file);
    if (appliedAt) {
      const iso =
        appliedAt instanceof Date
          ? appliedAt.toISOString()
          : String(appliedAt);
      console.log(`[applied] ${file} (${iso})`);
    } else {
      console.log(`[pending] ${file}`);
    }
  }
}

async function main() {
  const command = (process.argv[2] || "up").toLowerCase();
  if (command !== "up" && command !== "status") {
    console.error(`Unknown subcommand "${command}". Expected "up" or "status".`);
    process.exit(1);
  }

  const client = new Client({ connectionString: getConnectionString() });
  await client.connect();
  try {
    if (command === "up") {
      await runUp(client);
    } else {
      await runStatus(client);
    }
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`Migration error: ${message}`);
  process.exit(1);
});
