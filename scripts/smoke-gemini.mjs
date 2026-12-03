#!/usr/bin/env node
/**
 * Phase 5 live Gemini smoke test, run with a human present (makes ONE real Gemini call):
 *   LLM_MODE=live node scripts/smoke-gemini.mjs
 * Loads web/.env.local (values never printed) and runs web/src/server/llm/live.smoke.ts, which
 * exercises the production path: parsePreferences -> generateJson -> llm_cache + llm_events.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const webDir = path.join(repoRoot, "web");

function loadWebEnvLocal() {
  const envPath = path.join(webDir, ".env.local");
  if (!existsSync(envPath)) return;
  for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/);
    if (m && !process.env[m[1]]) {
      process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, "").trim();
    }
  }
}

loadWebEnvLocal();
if (process.env.LLM_MODE !== "live") {
  console.error("Run with LLM_MODE=live to execute the live Gemini smoke test.");
  process.exit(1);
}
for (const name of ["GEMINI_API_KEY", "GEMINI_MODEL", "DATABASE_URL"]) {
  if (!process.env[name]) {
    console.error(`${name} must be set in web/.env.local.`);
    process.exit(1);
  }
}

const result = spawnSync("pnpm", ["exec", "vitest", "run", "--config", "vitest.smoke.config.mts", "--silent=false"], {
  cwd: webDir,
  env: process.env,
  stdio: "inherit",
  shell: process.platform === "win32",
});
process.exit(result.status ?? 1);
