import { defineConfig, devices } from "@playwright/test";

import { E2E_BASE_URL, E2E_PORT, e2eEnv, PROJECT_ID } from "./e2e/env";

const env = e2eEnv();

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  globalSetup: "./e2e/global-setup.ts",
  use: {
    baseURL: E2E_BASE_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    // Locally, PW_CHANNEL=chrome reuses the installed Chrome instead of a downloaded Chromium.
    ...devices["Desktop Chrome"],
    channel: process.env.PW_CHANNEL || undefined,
  },
  webServer: [
    {
      command: `pnpm exec firebase emulators:start --only auth --project ${PROJECT_ID} --config e2e/firebase.json`,
      url: "http://127.0.0.1:9099",
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      stdout: "ignore",
    },
    {
      // Separate dist dir so the E2E build (emulator config inlined) never replaces .next.
      command: `pnpm exec next build && pnpm exec next start -p ${E2E_PORT}`,
      url: `${E2E_BASE_URL}/api/health`,
      env,
      reuseExistingServer: !process.env.CI,
      timeout: 300_000,
    },
  ],
});
