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
    globalForPg.jobpilotPool = new Pool({
      connectionString: DATABASE_URL,
      max: 5,
    });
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
