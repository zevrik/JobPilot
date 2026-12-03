import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

import { Client } from "pg";

import { e2eDatabaseUrl, e2eEnv } from "./env";

/** Reset the disposable DB to the fixture jobs, then seed the /demo user in LLM mock mode. */
export default async function globalSetup(): Promise<void> {
  const client = new Client({ connectionString: e2eDatabaseUrl() });
  await client.connect();
  try {
    await client.query(readFileSync(path.join(__dirname, "fixtures.sql"), "utf8"));
  } finally {
    await client.end();
  }

  execFileSync(
    process.execPath,
    ["--conditions=react-server", "--import", "tsx", "scripts/seed-demo.mts"],
    { cwd: path.join(__dirname, ".."), env: { ...process.env, ...e2eEnv() }, stdio: "inherit" },
  );
}
