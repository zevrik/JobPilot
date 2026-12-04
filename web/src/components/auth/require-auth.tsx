"use client";

import type { ReactNode } from "react";

import { useAuth } from "@/components/providers/auth-provider";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

/** Client-side UX route guard for authenticated pages under /app. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading, error, signingOut, signInWithGoogle } = useAuth();

  // While signing out we are on our way to the home page: keep the placeholder instead of the sign-in card.
  if (loading || signingOut) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <div className="w-full max-w-md space-y-4">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-32 w-full" />
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-6">
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle>Sign in to JobPilot</CardTitle>
            <CardDescription>
              Use your Google account to access your personalized job matches, saved roles, and preferences.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <Button onClick={signInWithGoogle} className="w-full">
              Continue with Google
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return <>{children}</>;
}
