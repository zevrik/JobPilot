import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // E2E builds use a separate output dir (see playwright.config.ts) so they never replace .next.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
