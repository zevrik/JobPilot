import { defineConfig } from "vitest/config";

// Manual live Gemini smoke test only (see scripts/smoke-gemini.mjs). Never used by `pnpm test` or CI.
export default defineConfig({
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    environment: "node",
    include: ["src/**/*.smoke.ts"],
  },
});
