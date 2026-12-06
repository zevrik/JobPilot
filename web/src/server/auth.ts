import "server-only";

import { cert, getApp, getApps, initializeApp, type App } from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import { z } from "zod";

import { getServerEnv } from "@/lib/env";
import { query } from "@/server/db";

const ServiceAccountSchema = z.object({
  project_id: z.string().min(1),
  client_email: z.string().min(1),
  private_key: z.string().min(1),
});

const DbUserRowSchema = z.object({
  id: z.string().uuid(),
  firebase_uid: z.string().min(1),
  email: z.string().nullable(),
  display_name: z.string().nullable(),
});

export interface AuthenticatedUser {
  id: string;
  firebaseUid: string;
  email: string | null;
  displayName: string | null;
}

/** Error raised when a request lacks a valid Firebase ID token. */
export class AuthError extends Error {
  readonly status = 401;
  readonly code = "UNAUTHORIZED";

  constructor(message = "Authentication required") {
    super(message);
    this.name = "AuthError";
  }
}

function getFirebaseAdminApp(): App {
  if (getApps().length > 0) {
    return getApp();
  }

  const env = getServerEnv();
  if (env.FIREBASE_SERVICE_ACCOUNT_BASE64) {
    let rawJson: unknown;
    try {
      const decoded = Buffer.from(env.FIREBASE_SERVICE_ACCOUNT_BASE64, "base64").toString("utf8");
      rawJson = JSON.parse(decoded);
    } catch {
      throw new Error("Invalid FIREBASE_SERVICE_ACCOUNT_BASE64 payload.");
    }
    const parsed = ServiceAccountSchema.parse(rawJson);
    return initializeApp({
      credential: cert({
        projectId: parsed.project_id,
        clientEmail: parsed.client_email,
        privateKey: parsed.private_key,
      }),
      projectId: parsed.project_id,
    });
  }

  return initializeApp({
    projectId: env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  });
}

function getAdminAuth(): Auth {
  return getAuth(getFirebaseAdminApp());
}

/** Delete a Firebase Auth user (account deletion). A user that no longer exists counts as deleted. */
export async function deleteFirebaseUser(firebaseUid: string): Promise<void> {
  try {
    await getAdminAuth().deleteUser(firebaseUid);
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code !== "auth/user-not-found") throw err;
  }
}

/**
 * The users row for recently seen sign-ins, per server instance. Every API request needs the user id; without this
 * each one began with an upsert (a database write and a round trip). Entries live for a minute and are refreshed
 * early when the token carries a new email or name; account deletion removes its entry (forgetCachedUser).
 */
const USER_CACHE_TTL_MS = 60_000;
const USER_CACHE_MAX = 1000;
const userCache = new Map<string, { user: AuthenticatedUser; expires: number }>();

/** Drop a cached users row (after deleting the account), so the next request upserts again. */
export function forgetCachedUser(firebaseUid: string): void {
  userCache.delete(firebaseUid);
}

/**
 * Verify the Bearer Firebase ID token on a request, upsert the user in PostgreSQL (at most once a minute per
 * instance, see userCache), and return the server-authenticated user record.
 */
export async function requireUser(request: Request): Promise<AuthenticatedUser> {
  const header = request.headers.get("authorization");
  if (!header) {
    throw new AuthError("Missing Authorization header");
  }

  const match = header.match(/^Bearer\s+(.+)$/i);
  const idToken = match?.[1]?.trim();
  if (!idToken) {
    throw new AuthError("Invalid Authorization header format");
  }

  let decodedUid: string;
  let decodedEmail: string | null = null;
  let decodedName: string | null = null;

  try {
    const decoded = await getAdminAuth().verifyIdToken(idToken);
    decodedUid = decoded.uid;
    decodedEmail = typeof decoded.email === "string" ? decoded.email : null;
    decodedName = typeof decoded.name === "string" ? decoded.name : null;
  } catch {
    throw new AuthError("Invalid or expired ID token");
  }

  const cached = userCache.get(decodedUid);
  if (
    cached &&
    cached.expires > Date.now() &&
    (decodedEmail === null || decodedEmail === cached.user.email) &&
    (decodedName === null || decodedName === cached.user.displayName)
  ) {
    return cached.user;
  }

  const rows = await query(
    `
    INSERT INTO users (firebase_uid, email, display_name)
    VALUES ($1, $2, $3)
    ON CONFLICT (firebase_uid) DO UPDATE SET
      email = COALESCE(EXCLUDED.email, users.email),
      display_name = COALESCE(EXCLUDED.display_name, users.display_name)
    RETURNING id, firebase_uid, email, display_name;
    `,
    [decodedUid, decodedEmail, decodedName],
    DbUserRowSchema,
  );

  const user = rows[0];
  if (!user) {
    throw new Error("Failed to upsert authenticated user");
  }

  const authenticated: AuthenticatedUser = {
    id: user.id,
    firebaseUid: user.firebase_uid,
    email: user.email,
    displayName: user.display_name,
  };
  if (userCache.size >= USER_CACHE_MAX) userCache.clear();
  userCache.set(decodedUid, { user: authenticated, expires: Date.now() + USER_CACHE_TTL_MS });
  return authenticated;
}
