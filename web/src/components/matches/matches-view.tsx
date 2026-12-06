"use client";

import { BriefcaseBusiness, RefreshCw, SearchX, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AnimatePresence, m } from "motion/react";
import { Suspense, useCallback, useMemo, useState } from "react";

import { CardListSkeleton, EmptyState, ErrorState, PageHeader } from "@/components/layout/page-parts";
import { LearnBanner } from "@/components/learn/learn-banner";
import { JobDrawer } from "@/components/matches/job-drawer";
import { MatchFiltersBar } from "@/components/matches/match-filters-bar";
import { MatchCard } from "@/components/matches/match-card";
import { listItemMotion } from "@/components/motion/primitives";
import { ResumeRankingPanel } from "@/components/resume/resume-ranking-panel";
import { Button } from "@/components/ui/button";
import { Pagination } from "@/components/ui/pagination";
import { useToast } from "@/components/ui/toast";
import {
  useExplainMatch,
  useMatchDetail,
  useMatches,
  usePreferences,
  useProfile,
  useRefreshMatches,
  useUpdateMatch,
} from "@/lib/api-client";
import type { MatchItem } from "@/lib/api-types";
import { targetSkillSet } from "@/lib/format";
import { DEFAULT_FILTERS, filtersToQuery, hasActiveFilters, parseFilters, type MatchFilters } from "@/lib/match-filters";
import { clampPage, MATCHES_PAGE_SIZE, pageCount, parsePage } from "@/lib/pagination";

const linkButton =
  "inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

/** Ranked matches: search and filters, refresh, cards with Save / Dismiss / Explain, and the job drawer. */
export function MatchesView() {
  // useSearchParams needs a Suspense boundary in the App Router.
  return (
    <Suspense fallback={<CardListSkeleton />}>
      <MatchesViewInner />
    </Suspense>
  );
}

function MatchesViewInner() {
  const { toast } = useToast();
  const searchParams = useSearchParams();
  const paramsKey = searchParams.toString();
  // Recomputed only when the URL changes, so the filter bar's debounce is not reset by unrelated renders.
  const filters = useMemo(() => parseFilters(new URLSearchParams(paramsKey)), [paramsKey]);
  const requestedPage = parsePage(searchParams.get("page"));
  const filtering = hasActiveFilters(filters);
  const matches = useMatches(false, filters);
  const preferences = usePreferences();
  const profile = useProfile();
  const refresh = useRefreshMatches();
  const update = useUpdateMatch();
  const explain = useExplainMatch();

  const [openId, setOpenId] = useState<number | null>(null);
  const detail = useMatchDetail(openId);

  const targets = useMemo(
    () => targetSkillSet(preferences.data?.parsed, profile.data?.skills),
    [preferences.data, profile.data],
  );
  // Dismissed jobs live on the Saved board, not in the ranked list.
  const visible = useMemo(() => (matches.data ?? []).filter((m) => m.status !== "dismissed"), [matches.data]);
  const listItem = visible.find((m) => m.id === openId) ?? null;
  const drawerMatch: MatchItem | null = detail.data
    ? { ...detail.data, explanation: listItem?.explanation ?? detail.data.explanation }
    : listItem;

  const hasPreferences = (preferences.data?.version ?? 0) > 0;

  const router = useRouter();
  const pathname = usePathname();
  const hrefFor = (page: number, f: MatchFilters = filters) => {
    const qs = filtersToQuery(f, page);
    return qs ? `${pathname}?${qs}` : pathname;
  };
  // Changing a filter starts again from page 1.
  const onFiltersChange = useCallback(
    (next: MatchFilters) => {
      const qs = filtersToQuery(next);
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [router, pathname],
  );

  const onRefresh = () =>
    refresh.mutate(undefined, {
      onSuccess: (r) => {
        toast({
          kind: r.budgetNotice ? "info" : "success",
          title: `Ranked ${r.candidates.toLocaleString()} jobs: ${r.matched} matches, ${r.filteredOut} filtered out`,
          description: r.budgetNotice ?? undefined,
        });
        // A fresh ranking starts from the top.
        router.replace(hrefFor(1), { scroll: false });
      },
    });

  const onSave = (m: MatchItem) =>
    update.mutate(
      { id: m.id, status: m.status === "saved" ? "new" : "saved" },
      { onSuccess: () => toast({ kind: "success", title: m.status === "saved" ? "Removed from saved" : "Saved" }) },
    );
  const onDismiss = (m: MatchItem) =>
    update.mutate(
      { id: m.id, status: "dismissed" },
      { onSuccess: () => toast({ kind: "info", title: "Dismissed", description: "Find it later on the Saved board." }) },
    );
  const onExplain = (m: MatchItem) =>
    explain.mutate(m.id, {
      onSuccess: (r) => {
        if (r.fallback) toast({ kind: "info", title: "Showing rule-based analysis", description: r.notice ?? undefined });
      },
    });

  const totalPages = pageCount(visible.length, MATCHES_PAGE_SIZE);
  const renderPage = (requested: number) => {
    const page = clampPage(requested, totalPages);
    const start = (page - 1) * MATCHES_PAGE_SIZE;
    const items = visible.slice(start, start + MATCHES_PAGE_SIZE);
    return (
      <>
        <p className="mb-3 text-sm text-muted-foreground" aria-live="polite">
          Showing {start + 1}–{start + items.length} of {visible.length.toLocaleString()}{" "}
          {filtering ? "matches for these filters" : "matches"}
        </p>
        {/* Keyed by the URL: a new page or filter shows a fresh staggered list; a dismissed card fades out and the rest slide up. */}
        <ol key={paramsKey} className="relative space-y-3" aria-label="Ranked matches" start={start + 1}>
          <AnimatePresence mode="popLayout" initial>
            {items.map((match, i) => (
              <m.li key={match.id} {...listItemMotion(i)}>
                <MatchCard
                  match={match}
                  rank={start + i + 1}
                  targets={targets}
                  actions={{
                    onOpen: (x) => setOpenId(x.id),
                    onSave,
                    onDismiss,
                    onExplain,
                    explainingId: explain.isPending ? explain.variables : null,
                    busyId: update.isPending ? update.variables?.id : null,
                  }}
                />
              </m.li>
            ))}
          </AnimatePresence>
        </ol>
        <Pagination className="mt-6" page={page} totalPages={totalPages} hrefFor={hrefFor} label="Matches pages" />
      </>
    );
  };

  const header = (
    <PageHeader
      title="Matches"
      description="Jobs ranked by fit with your preferences and skills. The top 3 include an AI summary; use Explain for any other job."
      actions={
        <Button onClick={onRefresh} disabled={refresh.isPending || !hasPreferences}>
          <RefreshCw className={refresh.isPending ? "h-4 w-4 animate-spin" : "h-4 w-4"} aria-hidden="true" />
          {refresh.isPending ? "Ranking…" : "Refresh matches"}
        </Button>
      }
    />
  );

  if (matches.isPending || preferences.isPending) {
    return (
      <div>
        {header}
        <CardListSkeleton />
      </div>
    );
  }

  if (matches.isError) {
    return (
      <div>
        {header}
        <ErrorState message={matches.error.message} onRetry={() => matches.refetch()} />
      </div>
    );
  }

  return (
    <div>
      {header}
      {hasPreferences && <LearnBanner />}
      <ResumeRankingPanel canRank={hasPreferences} onRank={onRefresh} />
      {!hasPreferences ? (
        <EmptyState
          icon={SlidersHorizontal}
          title="Tell JobPilot what you are looking for"
          description="Describe your ideal role in a sentence or two. JobPilot turns it into filters and ranks every open job against them."
          action={
            <Link href="/app/onboarding" className={linkButton}>
              Set up preferences
            </Link>
          }
        />
      ) : (
        <>
          {(visible.length > 0 || filtering) && (
            <MatchFiltersBar
              filters={filters}
              onChange={onFiltersChange}
              searching={matches.isFetching && matches.isPlaceholderData}
            />
          )}
          {visible.length === 0 && filtering ? (
            <EmptyState
              icon={SearchX}
              title="No matches for these filters"
              description="Try fewer words, another spelling, or a lower score. Search looks at job titles, companies, locations and skills."
              action={
                <Button variant="outline" onClick={() => onFiltersChange(DEFAULT_FILTERS)}>
                  Clear filters
                </Button>
              }
            />
          ) : visible.length === 0 ? (
            <EmptyState
              icon={BriefcaseBusiness}
              title="No ranked matches yet"
              description="Run a refresh to rank today's jobs against your preferences. If everything is filtered out, check the Filtered out page to see why."
              action={
                <Button onClick={onRefresh} disabled={refresh.isPending}>
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  Refresh matches
                </Button>
              }
            />
          ) : (
            renderPage(requestedPage)
          )}
        </>
      )}

      <JobDrawer
        open={openId !== null}
        match={drawerMatch}
        loading={detail.isPending}
        onClose={() => setOpenId(null)}
        onExplain={onExplain}
        explaining={explain.isPending && explain.variables === openId}
      />
    </div>
  );
}
