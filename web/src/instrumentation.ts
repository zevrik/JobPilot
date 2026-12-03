import * as Sentry from "@sentry/nextjs";

/** Load the Sentry SDK for the runtime that is starting (Node.js server or Edge). */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./sentry.server.config");
  }
  if (process.env.NEXT_RUNTIME === "edge") {
    await import("./sentry.edge.config");
  }
}

// Reports errors thrown in server components, route handlers, and middleware.
export const onRequestError = Sentry.captureRequestError;
