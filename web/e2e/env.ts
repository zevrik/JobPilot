/**
 * Environment for the E2E app server, seed, and checks. Everything points at local, disposable
 * services: a local Postgres (E2E_DATABASE_URL), the Firebase Auth Emulator, and LLM_MODE=mock.
 * Values set here override web/.env.local (Next.js never overrides variables already set).
 */
export const E2E_PORT = 3100;
export const E2E_BASE_URL = `http://127.0.0.1:${E2E_PORT}`;
export const EMULATOR_HOST = "127.0.0.1:9099";
export const PROJECT_ID = "demo-jobpilot"; // "demo-" projects are emulator-only

export function e2eDatabaseUrl(): string {
  const url = process.env.E2E_DATABASE_URL;
  if (!url) {
    throw new Error("Set E2E_DATABASE_URL to a disposable local Postgres with migrations applied.");
  }
  const host = new URL(url).hostname;
  if (!["localhost", "127.0.0.1", "postgres"].includes(host)) {
    throw new Error(`Refusing to run E2E against non-local database host "${host}".`);
  }
  return url;
}

export function e2eEnv(): Record<string, string> {
  return {
    DATABASE_URL: e2eDatabaseUrl(),
    DATABASE_URL_DIRECT: "",
    NEXT_PUBLIC_FIREBASE_API_KEY: "demo-api-key",
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: `${PROJECT_ID}.firebaseapp.com`,
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: PROJECT_ID,
    NEXT_PUBLIC_FIREBASE_APP_ID: "1:000000000000:web:e2e",
    NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST: EMULATOR_HOST,
    FIREBASE_AUTH_EMULATOR_HOST: EMULATOR_HOST,
    FIREBASE_SERVICE_ACCOUNT_BASE64: "",
    GCLOUD_PROJECT: PROJECT_ID,
    LLM_MODE: "mock",
    GEMINI_API_KEY: "",
    GEMINI_MODEL: "",
    GEMINI_FALLBACK_MODEL: "",
    NEXT_DIST_DIR: ".next-e2e",
  };
}
