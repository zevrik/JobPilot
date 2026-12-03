"use client";

import Link from "next/link";

import { ThemeToggle } from "@/components/layout/theme-toggle";
import { useAuth } from "@/components/providers/auth-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export default function HomePage() {
  const { user, loading, signInWithGoogle } = useAuth();

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4 sm:px-6">
          <Link href="/" className="text-base font-semibold tracking-tight">
            JobPilot
          </Link>
          <div className="flex items-center gap-3">
            <ThemeToggle />
            {user ? (
              <Link
                href="/app/matches"
                className="inline-flex h-9 items-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90"
              >
                Open workspace
              </Link>
            ) : (
              <Button size="sm" onClick={signInWithGoogle} disabled={loading}>
                Sign in with Google
              </Button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center gap-8 px-4 py-16 sm:px-6">
        <div className="space-y-4">
          <Badge variant="secondary">Phase 4 Foundation</Badge>
          <h1 className="max-w-2xl text-4xl font-bold tracking-tight sm:text-5xl">
            Honest job matching without ghost posts or noise.
          </h1>
          <p className="max-w-xl text-base text-muted-foreground sm:text-lg">
            Daily ingested roles from public company boards, deduplicated, checked for staleness,
            and matched against your real preferences.
          </p>
          <div className="flex flex-wrap gap-3 pt-2">
            {user ? (
              <Link
                href="/app/matches"
                className="inline-flex h-11 items-center rounded-lg bg-primary px-6 text-sm font-medium text-primary-foreground hover:opacity-90"
              >
                Go to Matches
              </Link>
            ) : (
              <Button size="lg" onClick={signInWithGoogle} disabled={loading}>
                Continue with Google
              </Button>
            )}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle>Verified Sign-In</CardTitle>
              <CardDescription>
                Google authentication verified server-side via Firebase Admin and synced to Neon PostgreSQL.
              </CardDescription>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Quality Signals</CardTitle>
              <CardDescription>
                Automatic duplicate detection and flags for stale, vague, or reposted listings.
              </CardDescription>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Transparent Filters</CardTitle>
              <CardDescription>
                Every filtered-out job keeps a clear human-readable reason you can inspect anytime.
              </CardDescription>
            </CardHeader>
          </Card>
        </div>
      </main>
    </div>
  );
}
