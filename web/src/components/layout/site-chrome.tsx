"use client";

import Link from "next/link";

import { LogoMark } from "@/components/layout/logo-mark";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { useAuth } from "@/components/providers/auth-provider";
import { Button } from "@/components/ui/button";

export const primaryLink =
  "inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-primary px-5 text-sm font-medium text-primary-foreground hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";
export const secondaryLink =
  "inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-border bg-card px-5 text-sm font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

export function Logo() {
  return (
    <Link href="/" className="flex items-center gap-2 rounded text-lg font-extrabold tracking-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <LogoMark className="h-8 w-8" />
      <span>
        Job<span className="text-primary">Pilot</span>
      </span>
    </Link>
  );
}

/** Public header: logo, demo link, theme toggle, and sign-in / open-workspace action. */
export function SiteHeader() {
  const { user, loading, signInWithGoogle } = useAuth();
  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background/85 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <Logo />
        <nav aria-label="Site" className="flex items-center gap-1 sm:gap-2">
          <Link
            href="/demo"
            className="hidden rounded-md px-3 py-2 text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:inline-flex"
          >
            Live demo
          </Link>
          <ThemeToggle />
          {user ? (
            <Link href="/app/matches" className={`${primaryLink} h-9 px-4`}>
              Open app
            </Link>
          ) : (
            <Button size="sm" onClick={signInWithGoogle} disabled={loading}>
              Sign in
            </Button>
          )}
        </nav>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="border-t border-border">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex items-center gap-3">
          <Logo />
          <span>Honest job matching from public company boards.</span>
        </div>
        <nav aria-label="Footer" className="flex flex-wrap gap-4">
          <Link href="/demo" className="hover:text-foreground">
            Demo
          </Link>
          <Link href="/app/matches" className="hover:text-foreground">
            Sign in
          </Link>
          <Link href="/report-card" className="hover:text-foreground">
            AI report card
          </Link>
          <Link href="/privacy" className="hover:text-foreground">
            Privacy
          </Link>
          <a href="https://github.com/zevrik/JobPilot" target="_blank" rel="noopener noreferrer" className="hover:text-foreground">
            Source code<span className="sr-only"> (opens in a new tab)</span>
          </a>
        </nav>
      </div>
    </footer>
  );
}
