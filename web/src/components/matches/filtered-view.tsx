"use client";

import { ChevronDown, Eye, FilterX } from "lucide-react";
import { AnimatePresence, m } from "motion/react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { CardListSkeleton, EmptyState, ErrorState, PageHeader } from "@/components/layout/page-parts";
import { JobDrawer } from "@/components/matches/job-drawer";
import { QualityBadge } from "@/components/matches/score-visuals";
import { FadeIn, listItemMotion, staggerDelay } from "@/components/motion/primitives";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast";
import { useMatchDetail, useMatches, useMatchSummary, useUpdateMatch } from "@/lib/api-client";
import type { MatchItem } from "@/lib/api-types";

const PREVIEW = 5;
// Module-level alias: inside the list map, `m` names the match.
const MotionLi = m.li;

/** Reason category, e.g. "Excluded industry: gambling" → "Excluded industry". Mirrors the summary API. */
function category(reason: string | null): string {
  return (reason ?? "Other").split(":")[0].trim() || "Other";
}

function ReasonGroup({
  reason,
  total,
  items,
  onOpen,
  onShow,
  busyId,
}: {
  reason: string;
  total: number;
  items: MatchItem[];
  onOpen: (m: MatchItem) => void;
  onShow: (m: MatchItem) => void;
  busyId: number | null;
}) {
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? items : items.slice(0, PREVIEW);
  const headingId = `reason-${reason.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`;

  return (
    <Card className="overflow-hidden" role="region" aria-labelledby={headingId}>
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
        <h2 id={headingId} className="text-sm font-semibold">
          {reason}
        </h2>
        <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium tabular-nums">
          {total.toLocaleString()} {total === 1 ? "job" : "jobs"}
        </span>
      </div>
      {/* "Show anyway" fades the job out of its group; "Show all" fades the rest in. */}
      <ul className="divide-y divide-border">
        <AnimatePresence initial={false}>
          {shown.map((m) => (
            <MotionLi key={m.id} {...listItemMotion()} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
              <div className="min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => onOpen(m)}
                  className="text-left text-sm font-medium hover:underline focus-visible:rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {m.job.title}
                </button>
                <p className="truncate text-xs text-muted-foreground">
                  {m.job.company}
                  {m.job.location ? ` · ${m.job.location}` : ""}
                </p>
                {m.filterReason && (
                  <Badge variant="warning" className="mt-1.5 max-w-full font-normal">
                    <span className="sr-only">Filter reason: </span>
                    <span className="truncate">{m.filterReason}</span>
                  </Badge>
                )}
              </div>
              <span className="text-xs tabular-nums text-muted-foreground">Fit {m.score}</span>
              <QualityBadge flags={m.job.flags} qualityScore={m.job.qualityScore} />
              <Button size="sm" variant="outline" onClick={() => onShow(m)} disabled={busyId === m.id}>
                <Eye className="h-4 w-4" aria-hidden="true" />
                Show anyway
              </Button>
            </MotionLi>
          ))}
        </AnimatePresence>
      </ul>
      {items.length > PREVIEW && (
        <button
          type="button"
          onClick={() => setExpanded((e) => !e)}
          aria-expanded={expanded}
          className="flex w-full items-center justify-center gap-1 border-t border-border py-2.5 text-sm font-medium text-primary hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          {expanded ? "Show fewer" : `Show all ${items.length.toLocaleString()}`}
          <ChevronDown className={expanded ? "h-4 w-4 rotate-180" : "h-4 w-4"} aria-hidden="true" />
        </button>
      )}
      {total > items.length && (
        <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">
          Showing the {items.length.toLocaleString()} best-scoring of {total.toLocaleString()}.
        </p>
      )}
    </Card>
  );
}

/** Jobs excluded by hard filters, grouped by reason, each with "Show anyway". */
export function FilteredView() {
  const { toast } = useToast();
  const matches = useMatches(true);
  const summary = useMatchSummary();
  const update = useUpdateMatch();
  const [openId, setOpenId] = useState<number | null>(null);
  const detail = useMatchDetail(openId);

  const groups = useMemo(() => {
    const byReason = new Map<string, MatchItem[]>();
    for (const m of matches.data ?? []) {
      const key = category(m.filterReason);
      byReason.set(key, [...(byReason.get(key) ?? []), m]);
    }
    const totals = new Map((summary.data?.filteredByReason ?? []).map((r) => [r.reason, r.count]));
    return [...byReason.entries()]
      .map(([reason, items]) => ({ reason, items, total: Math.max(totals.get(reason) ?? 0, items.length) }))
      .sort((a, b) => b.total - a.total);
  }, [matches.data, summary.data]);

  const onShow = (m: MatchItem) =>
    update.mutate(
      { id: m.id, filteredOut: false },
      {
        onSuccess: () =>
          toast({ kind: "success", title: "Moved to Matches", description: `${m.job.title} will stay visible after refreshes.` }),
      },
    );

  const total = summary.data?.filtered ?? matches.data?.length ?? 0;
  const header = (
    <PageHeader
      title="Filtered out"
      description={
        matches.data
          ? `${total.toLocaleString()} jobs were excluded by your hard filters. Nothing is hidden silently: here is every reason.`
          : "Jobs excluded by your hard filters, grouped by reason."
      }
    />
  );

  if (matches.isPending) {
    return (
      <div>
        {header}
        <CardListSkeleton count={3} />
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
      {groups.length === 0 ? (
        <EmptyState
          icon={FilterX}
          title="Nothing filtered out"
          description="No job broke one of your hard rules (excluded companies or industries, work mode, seniority, salary). Tighten your filters on the Profile page if you see too much."
          action={
            <Link href="/app/profile" className="text-sm font-medium text-primary hover:underline">
              Edit filters
            </Link>
          }
        />
      ) : (
        <div className="space-y-4">
          {groups.map((g, i) => (
            <FadeIn key={g.reason} delay={staggerDelay(i, 0.06)}>
              <ReasonGroup
                reason={g.reason}
                total={g.total}
                items={g.items}
                onOpen={(m) => setOpenId(m.id)}
                onShow={onShow}
                busyId={update.isPending ? (update.variables?.id ?? null) : null}
              />
              </FadeIn>
            ))}
          </div>
        )}
        <JobDrawer
          open={openId !== null}
          match={detail.data ?? (matches.data ?? []).find((m) => m.id === openId) ?? null}
          loading={detail.isPending}
          onClose={() => setOpenId(null)}
        />
      </div>
    );
  }
