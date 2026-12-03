import "server-only";

import { Pool } from "pg";
import type { z } from "zod";

import { getServerEnv } from "@/lib/env";

const globalForPg = globalThis as unknown as {
  jobpilotPool?: Pool;
};

/** Return the singleton PostgreSQL connection pool (max 5 connections). */
export function getPool(): Pool {
  if (!globalForPg.jobpilotPool) {
    const { DATABASE_URL } = getServerEnv();
    const pool = new Pool({
      connectionString: DATABASE_URL,
      max: 5,
      // Close idle connections before the network/Neon drops them, and detect dead sockets early.
      idleTimeoutMillis: 10_000,
      keepAlive: true,
      connectionTimeoutMillis: 10_000,
    });
    // An idle client whose socket is reset (e.g. ECONNRESET) emits 'error' on the pool. Without a
    // listener Node turns that into an uncaughtException; with one, pg discards the dead client.
    pool.on("error", (err) => {
      console.warn(`[db] idle client error, connection discarded: ${err.message}`);
    });
    globalForPg.jobpilotPool = pool;
  }
  return globalForPg.jobpilotPool;
}

/** Execute a parameterized SQL query and validate every returned row with Zod. */
export async function query<T>(
  sql: string,
  params: unknown[],
  schema: z.ZodType<T>,
): Promise<T[]> {
  const pool = getPool();
  const result = await pool.query(sql, params);
  return result.rows.map((row) => schema.parse(row));
}

export type QueryFn = typeof query;

/** Run `fn` inside one transaction on a dedicated connection; rolls back if `fn` throws. */
export async function withTransaction<T>(fn: (tx: QueryFn) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  const tx: QueryFn = async (sql, params, schema) => {
    const result = await client.query(sql, params);
    return result.rows.map((row) => schema.parse(row));
  };
  try {
    await client.query("BEGIN");
    const out = await fn(tx);
    await client.query("COMMIT");
    return out;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

/** Close the pool (CLI scripts only; the web server keeps it for the process lifetime). */
export async function closePool(): Promise<void> {
  const pool = globalForPg.jobpilotPool;
  globalForPg.jobpilotPool = undefined;
  await pool?.end();
}
