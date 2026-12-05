"use client";

import {
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from "firebase/auth";
import { useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { clearAskHistory } from "@/lib/ask-history";
import { getFirebaseAuth, googleProvider } from "@/lib/firebase";

export interface DbUser {
  id: string;
  email: string | null;
  displayName: string | null;
}

interface AuthContextValue {
  user: User | null;
  dbUser: DbUser | null;
  loading: boolean;
  error: string | null;
  /** True from "Sign out" until the home page is shown, so guarded pages don't flash the sign-in card. */
  signingOut: boolean;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  getIdToken: () => Promise<string | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/** Perform an authenticated fetch attaching the current Firebase ID token. */
export async function fetchWithAuth(
  input: RequestInfo | URL,
  init: RequestInit = {},
): Promise<Response> {
  const auth = getFirebaseAuth();
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error("User is not signed in");
  }
  const token = await currentUser.getIdToken();
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  return fetch(input, { ...init, headers });
}

/** Provides Firebase Google sign-in state and server-verified user sync. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [dbUser, setDbUser] = useState<DbUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();

  // Sign-out is finished once the redirect has changed the page (React's "adjust state on change" pattern).
  const [lastPathname, setLastPathname] = useState(pathname);
  if (pathname !== lastPathname) {
    setLastPathname(pathname);
    if (signingOut) setSigningOut(false);
  }

  useEffect(() => {
    const auth = getFirebaseAuth();
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      setUser(fbUser);
      setError(null);

      if (!fbUser) {
        setDbUser(null);
        setLoading(false);
        return;
      }

      try {
        const token = await fbUser.getIdToken();
        const res = await fetch("/api/me", {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) {
          throw new Error("Failed to sync user profile with server");
        }
        const profile = (await res.json()) as DbUser;
        setDbUser(profile);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Authentication sync failed");
      } finally {
        setLoading(false);
      }
    });

    return () => unsubscribe();
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setError(null);
    const auth = getFirebaseAuth();
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed");
    }
  }, []);

  /** Signs out, drops the previous user's cached data, and goes to the home page. */
  const signOut = useCallback(async () => {
    setError(null);
    setSigningOut(true);
    try {
      await firebaseSignOut(getFirebaseAuth());
    } catch (err) {
      setSigningOut(false);
      setError(err instanceof Error ? err.message : "Sign-out failed");
      return;
    }
    setDbUser(null);
    queryClient.clear();
    clearAskHistory();
    router.replace("/");
  }, [queryClient, router]);

  const getIdToken = useCallback(async (): Promise<string | null> => {
    const currentUser = getFirebaseAuth().currentUser;
    if (!currentUser) return null;
    return currentUser.getIdToken();
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      dbUser,
      loading,
      error,
      signingOut,
      signInWithGoogle,
      signOut,
      getIdToken,
    }),
    [user, dbUser, loading, error, signingOut, signInWithGoogle, signOut, getIdToken],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/** Access current Firebase + server-synced auth state and actions. */
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside <AuthProvider>");
  }
  return ctx;
}
