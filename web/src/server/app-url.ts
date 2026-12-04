import "server-only";

/**
 * The public base URL for links in emails: APP_URL when set, else Vercel's production domain, else the
 * request's own origin (local development). No trailing slash.
 */
export function getAppUrl(request?: Request): string {
  const explicit = process.env.APP_URL?.trim();
  if (explicit) return explicit.replace(/\/+$/, "");
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (vercel) return `https://${vercel.replace(/\/+$/, "")}`;
  if (request) return new URL(request.url).origin;
  return "http://localhost:3000";
}
