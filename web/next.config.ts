import { withSentryConfig } from "@sentry/nextjs/config";
import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

/** Sentry ingest origin from the DSN (the DSN itself is public by design). */
function sentryOrigin(): string | null {
  try {
    return process.env.SENTRY_DSN ? `https://${new URL(process.env.SENTRY_DSN).host}` : null;
  } catch {
    return null;
  }
}

/**
 * Basic Content-Security-Policy. Next.js inlines bootstrap scripts, so script-src needs
 * 'unsafe-inline' (nonces would force every page to render dynamically).
 */
function contentSecurityPolicy(): string {
  const authDomain = process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN;
  const emulator = process.env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST;
  const firebaseFrames = ["https://*.firebaseapp.com", "https://accounts.google.com"];
  if (authDomain) firebaseFrames.push(`https://${authDomain}`);
  const connect = [
    "'self'",
    "https://identitytoolkit.googleapis.com",
    "https://securetoken.googleapis.com",
    "https://www.googleapis.com",
    "https://apis.google.com",
    sentryOrigin(),
    emulator ? `http://${emulator}` : null,
  ];
  const directives: Record<string, (string | null)[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", "'unsafe-inline'", "https://apis.google.com", isDev ? "'unsafe-eval'" : null],
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:", "https://lh3.googleusercontent.com"],
    "font-src": ["'self'", "data:"],
    "connect-src": connect,
    "frame-src": [...firebaseFrames, emulator ? `http://${emulator}` : null],
    "worker-src": ["'self'", "blob:"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
  };
  return Object.entries(directives)
    .map(([name, values]) => `${name} ${values.filter(Boolean).join(" ")}`)
    .join("; ");
}

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy() },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  // E2E builds use a separate output dir (see playwright.config.ts) so they never replace .next.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  env: {
    NEXT_PUBLIC_SENTRY_DSN: process.env.SENTRY_DSN ?? "",
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default withSentryConfig(nextConfig, {
  org: "neel-3k",
  project: "jobpilot",
  // Source maps upload only when the token is present (Vercel builds); local/CI builds skip it.
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: !process.env.CI,
  widenClientFileUpload: true,
  sourcemaps: { deleteSourcemapsAfterUpload: true },
  telemetry: false,
});
