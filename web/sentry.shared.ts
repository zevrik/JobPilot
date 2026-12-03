import type * as Sentry from "@sentry/nextjs";

type DataCollection = NonNullable<Parameters<typeof Sentry.init>[0]["dataCollection"]>;

/**
 * Shared Sentry privacy settings. Request bodies hold resume and preference text and headers hold
 * Firebase bearer tokens, so the SDK collects none of them: errors and stack traces only.
 */
export const SENTRY_DATA_COLLECTION: DataCollection = {
  userInfo: false,
  cookies: false,
  httpHeaders: false,
  httpBodies: [],
  urlQueryParams: false,
};
