import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
    coverage: {
      provider: "v8",
      // Thresholds guard the rule-bearing modules: ranking and the Gemini layer.
      include: ["src/server/ranking/**", "src/server/llm/**"],
      exclude: ["**/*.test.ts", "**/*.smoke.ts"],
      reporter: ["text-summary", "text"],
      thresholds: {
        statements: 90,
        lines: 90,
        functions: 90,
        branches: 85,
      },
    },
  },
});
