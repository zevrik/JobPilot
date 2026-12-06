"use client";

import {
  Activity,
  Bookmark,
  Bot,
  BriefcaseBusiness,
  FileText,
  FilterX,
  LogOut,
  Menu,
  Route,
  Search,
  Settings,
  Sparkles,
  UserCircle,
  X,
} from "lucide-react";
import { m } from "motion/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";

import { CommandPalette } from "@/components/layout/command-palette";
import { Logo } from "@/components/layout/site-chrome";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { JobDrawer } from "@/components/matches/job-drawer";
import { useAuth } from "@/components/providers/auth-provider";
import { Button } from "@/components/ui/button";
import { useMatchDetail } from "@/lib/api-client";
import { cn } from "@/lib/utils";

const NAV_ITEMS = [
  { href: "/app/onboarding", label: "Get started", icon: Sparkles },
  { href: "/app/matches", label: "Matches", icon: BriefcaseBusiness },
  { href: "/app/ask", label: "Ask JobPilot", icon: Bot },
  { href: "/app/roadmap", label: "Skill roadmap", icon: Route },
  { href: "/app/resume", label: "Resume score", icon: FileText },
  { href: "/app/filtered", label: "Filtered out", icon: FilterX },
  { href: "/app/saved", label: "Saved", icon: Bookmark },
  { href: "/app/profile", label: "Profile", icon: UserCircle },
  { href: "/app/pipeline", label: "Pipeline", icon: Activity },
  { href: "/app/settings", label: "Settings", icon: Settings },
] as const;

/** Authenticated workspace shell with navigation sidebar, top bar, and user menu. */
export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { user, dbUser, signOut } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  // A match picked in the command palette opens in a drawer on top of the current page.
  const [paletteMatchId, setPaletteMatchId] = useState<number | null>(null);
  const paletteMatch = useMatchDetail(paletteMatchId);
  const paneRef = useRef<HTMLDivElement>(null);
  usePaneKeyboardScroll(paneRef);

  const displayLabel =
    dbUser?.displayName || user?.displayName || dbUser?.email || user?.email || "Account";

  // Rendered twice (desktop sidebar, mobile menu): each copy gets its own pill id so they never share one.
  const navContent = (where: "side" | "mobile") => (
    <nav aria-label="Workspace navigation" className="flex flex-col gap-1 p-3">
      {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
        const active = pathname === href || pathname.startsWith(`${href}/`);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            onClick={() => setMobileOpen(false)}
            className={cn(
              "relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              active ? "text-accent-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {/* The active highlight glides from the old page's link to the new one. */}
            {active && (
              <m.span
                layoutId={`nav-pill-${where}`}
                className="absolute inset-0 rounded-lg bg-accent"
                transition={{ type: "spring", stiffness: 500, damping: 40 }}
                aria-hidden="true"
              />
            )}
            <Icon className="relative h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="relative">{label}</span>
          </Link>
        );
      })}
    </nav>
  );

  return (
    // The window never scrolls: the shell fills the viewport and only the content pane (below the top bar,
    // beside the sidebar) has a scrollbar. The sidebar and top bar sit outside it, so they never move.
    <div className="flex h-dvh overflow-hidden bg-background text-foreground">
      {/* Desktop sidebar: scrolls on its own only if it is taller than the screen. */}
      <aside className="app-scroll hidden w-60 shrink-0 border-r border-border bg-card [view-transition-name:app-sidebar] md:flex md:flex-col md:overflow-y-auto">
        <div className="flex h-14 items-center border-b border-border px-4">
          <Logo />
        </div>
        {navContent("side")}
      </aside>

      {/* Mobile navigation overlay */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 flex w-64 flex-col border-r border-border bg-card">
            <div className="flex h-14 items-center justify-between border-b border-border px-4">
              <Logo />
              <Button
                variant="ghost"
                size="icon"
                aria-label="Close navigation menu"
                onClick={() => setMobileOpen(false)}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
            {navContent("mobile")}
          </aside>
        </div>
      )}

      {/* Main area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="z-40 flex h-14 shrink-0 items-center justify-between border-b border-border bg-card px-4 [view-transition-name:app-header] sm:px-6">
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="icon"
              className="md:hidden"
              aria-label="Open navigation menu"
              onClick={() => setMobileOpen(true)}
            >
              <Menu className="h-5 w-5" />
            </Button>
            <span className="text-sm font-medium text-muted-foreground md:hidden">
              JobPilot
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-keyshortcuts="Control+K Meta+K"
              className="flex h-9 items-center gap-2 rounded-lg border border-border px-2.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Search className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">Search</span>
              <kbd className="hidden rounded border border-border bg-muted px-1.5 font-sans text-[11px] lg:inline">Ctrl K</kbd>
              <span className="sr-only sm:hidden">Open command palette</span>
            </button>
            <ThemeToggle />
            <div className="flex items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-sm">
              <span className="max-w-[160px] truncate font-medium">
                {displayLabel}
              </span>
              <Button
                variant="ghost"
                size="sm"
                onClick={signOut}
                aria-label="Sign out"
                className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Sign out</span>
              </Button>
            </div>
          </div>
        </header>

        {/*
          relative: absolutely positioned descendants (e.g. sr-only inputs) must be contained here, or they
          make the document itself taller and the window scrolls again.
          scroll-padding matches main's padding, so navigation (which scrolls the page into view) lands at 0.
        */}
        <div
          ref={paneRef}
          id="content-scroll"
          className="app-scroll relative min-h-0 flex-1 scroll-pt-4 overflow-y-auto sm:scroll-pt-6"
        >
          <main id="main" className="mx-auto w-full max-w-6xl p-4 sm:p-6">{children}</main>
        </div>
      </div>

      <CommandPalette
        navItems={NAV_ITEMS}
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        onOpenMatch={setPaletteMatchId}
      />
      <JobDrawer
        open={paletteMatchId !== null}
        match={paletteMatch.data ?? null}
        loading={paletteMatch.isPending}
        onClose={() => setPaletteMatchId(null)}
      />
    </div>
  );
}

const KEY_SCROLL_LINE = 40;

/**
 * With the window fixed, the browser only key-scrolls the content pane once something inside it has focus.
 * When nothing is focused (fresh page load, or after clicking the sidebar background), route the usual scroll
 * keys to the pane. Keys aimed at a control, a dialog or another scroller keep their native behaviour.
 */
function usePaneKeyboardScroll(paneRef: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.target !== document.body && e.target !== document.documentElement) return;
      const pane = paneRef.current;
      if (!pane) return;
      const page = pane.clientHeight * 0.875;
      let top: number | null = null;
      if (e.key === "Home") top = 0;
      else if (e.key === "End") top = pane.scrollHeight;
      let by: number | null = null;
      if (e.key === "PageDown" || (e.key === " " && !e.shiftKey)) by = page;
      else if (e.key === "PageUp" || (e.key === " " && e.shiftKey)) by = -page;
      else if (e.key === "ArrowDown") by = KEY_SCROLL_LINE;
      else if (e.key === "ArrowUp") by = -KEY_SCROLL_LINE;
      if (top === null && by === null) return;
      e.preventDefault();
      if (top !== null) pane.scrollTo({ top });
      else pane.scrollBy({ top: by ?? 0 });
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [paneRef]);
}
