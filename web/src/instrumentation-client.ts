import * as Sentry from "@sentry/nextjs";
import { z } from "zod";

import { SENTRY_DATA_COLLECTION } from "./sentry.shared";

// The CSP forbids eval; without this Zod probes `new Function("")` on first parse, which the
// browser reports as a CSP violation (harmless, but it shows in DevTools and Lighthouse).
z.config({ jitless: true });

// The DSN is public by design (it only allows sending events); next.config.ts copies SENTRY_DSN here at build time.
const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

if (dsn) {
  Sentry.init({
    dsn,
    environment: process.env.NEXT_PUBLIC_VERCEL_ENV ?? process.env.NODE_ENV,
    tracesSampleRate: 0.1,
    // No session replay, no user data, headers, or bodies: errors only.
    dataCollection: SENTRY_DATA_COLLECTION,
  });
}

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
