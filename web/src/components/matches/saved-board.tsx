"use client";

import {
  Bookmark,
  CheckCircle2,
  ExternalLink,
  MessagesSquare,
  NotebookPen,
  RotateCcw,
  Send,
  Wand2,
  X,
  type LucideIcon,
} from "lucide-react";
import { LayoutGroup, m } from "motion/react";
import Link from "next/link";
import { useState } from "react";

import { CardListSkeleton, EmptyState, ErrorState, PageHeader } from "@/components/layout/page-parts";
import { JobDrawer } from "@/components/matches/job-drawer";
import { EASE_OUT, ENTER, staggerDelay } from "@/components/motion/primitives";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast";
import { useBoardMatches, useMatchDetail, useUpdateMatch } from "@/lib/api-client";
import type { MatchItem, MatchStatus } from "@/lib/api-types";
import { formatDay } from "@/lib/format";

type Column = "saved" | "applied" | "dismissed";

const COLUMNS: { status: Column; title: string; icon: LucideIcon; empty: string }[] = [
  { status: "saved", title: "Saved", icon: Bookmark, empty: "Save a job from Matches to keep it here." },
  { status: "applied", title: "Applied", icon: CheckCircle2, empty: "Mark a saved job as applied once you send it." },
  { status: "dismissed", title: "Dismissed", icon: X, empty: "Dismissed jobs land here so you can restore them." },
];

const MOVES: Record<Column, { to: MatchStatus; label: string; icon: LucideIcon }[]> = {
  saved: [
    { to: "applied", label: "Mark applied", icon: Send },
    { to: "dismissed", label: "Dismiss", icon: X },
  ],
  applied: [{ to: "saved", label: "Back to saved", icon: RotateCcw }],
  dismissed: [
    { to: "new", label: "Restore", icon: RotateCcw },
    { to: "saved", label: "Save", icon: Bookmark },
  ],
};

const MOVE_TOAST: Record<MatchStatus, string> = {
  new: "Restored to Matches",
  saved: "Moved to Saved",
  applied: "Marked as applied",
  dismissed: "Dismissed",
};

// Module-level alias: inside the column map, `m` names the match.
const MotionLi = m.li;

/** Saved / Applied / Dismissed columns with move buttons. */
export function SavedBoard() {
  const { toast } = useToast();
  const board = useBoardMatches();
  const update = useUpdateMatch();
  const [openId, setOpenId] = useState<number | null>(null);
  const detail = useMatchDetail(openId);
  const items = board.data ?? [];

  const move = (m: MatchItem, to: MatchStatus) =>
    update.mutate({ id: m.id, status: to }, { onSuccess: () => toast({ kind: "success", title: MOVE_TOAST[to] }) });

  const header = (
    <PageHeader
      title="Saved"
      description="Track the jobs you care about, from saved to applied. Open a job to add notes or change the applied date."
    />
  );

  if (board.isPending) {
    return (
      <div>
        {header}
        <CardListSkeleton count={3} />
      </div>
    );
  }
  if (board.isError) {
    return (
      <div>
        {header}
        <ErrorState message={board.error.message} onRetry={() => board.refetch()} />
      </div>
    );
  }

  return (
    <div>
      {header}
      {items.length === 0 ? (
        <EmptyState
          icon={Bookmark}
          title="No saved jobs yet"
          description="Use Save on any match to start your shortlist. Dismissed jobs also show up here."
          action={
            <Link href="/app/matches" className="text-sm font-medium text-primary hover:underline">
              Go to Matches
            </Link>
          }
        />
      ) : (
        // One layout group: a card moved to another column glides there instead of jumping.
        <LayoutGroup>
          <div className="grid gap-4 lg:grid-cols-3">
            {COLUMNS.map(({ status, title, icon: Icon, empty }) => {
              const col = items.filter((m) => m.status === status);
              const headingId = `col-${status}`;
              return (
                <section key={status} aria-labelledby={headingId} className="flex flex-col rounded-xl border border-border bg-muted/40 p-3">
                  <div className="mb-3 flex items-center gap-2 px-1">
                    <Icon className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    <h2 id={headingId} className="text-sm font-semibold">
                      {title}
                    </h2>
                    <span className="ml-auto rounded-full bg-card px-2 py-0.5 text-xs font-medium tabular-nums">{col.length}</span>
                  </div>
                  {col.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-border p-4 text-center text-sm text-muted-foreground">{empty}</p>
                  ) : (
                    <ul className="space-y-2">
                      {col.map((m, i) => (
                        <MotionLi
                          key={m.id}
                          layoutId={`board-${m.id}`}
                          layout="position"
                          initial={{ opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0, transition: { ...ENTER, delay: staggerDelay(i) } }}
                          transition={{ layout: { duration: 0.3, ease: EASE_OUT } }}
                        >
                          <Card className="p-3">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <button
                                  type="button"
                                  onClick={() => setOpenId(m.id)}
                                  className="text-left text-sm font-medium leading-snug hover:underline focus-visible:rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                  {m.job.title}
                                </button>
                                <p className="truncate text-xs text-muted-foreground">{m.job.company}</p>
                                {status === "applied" && (
                                  <p className="mt-0.5 text-xs font-medium text-success">
                                    {m.appliedAt ? `Applied ${formatDay(m.appliedAt)}` : "Applied (date not set)"}
                                  </p>
                                )}
                              </div>
                              <span className="shrink-0 text-xs font-semibold tabular-nums" aria-label={`Fit score ${m.score}`}>
                                {m.score}
                              </span>
                            </div>
                            {m.notes && (
                              <p className="mt-2 flex gap-1.5 text-xs text-muted-foreground">
                                <NotebookPen className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-label="Your notes" />
                                <span className="line-clamp-2 whitespace-pre-line">{m.notes}</span>
                              </p>
                            )}
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              {MOVES[status].map(({ to, label, icon: MoveIcon }) => (
                                <Button
                                  key={to}
                                  size="sm"
                                  variant="outline"
                                  className="h-7 px-2 text-xs"
                                  onClick={() => move(m, to)}
                                  disabled={update.isPending && update.variables?.id === m.id}
                                  aria-label={`${label}: ${m.job.title}`}
                                >
                                  <MoveIcon className="h-3.5 w-3.5" aria-hidden="true" />
                                  {label}
                                </Button>
                              ))}
                              <a
                                href={m.job.applyUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium text-primary hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              >
                                Apply
                                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                                <span className="sr-only">(opens in a new tab)</span>
                              </a>
                              {status !== "dismissed" && (
                                <Link
                                  href={`/app/tailor/${m.id}`}
                                  className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium text-primary hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                  <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  Tailor
                                  <span className="sr-only">resume for {m.job.title}</span>
                                </Link>
                              )}
                              {(status === "saved" || status === "applied") && (
                                <Link
                                  href={`/app/interview/${m.id}`}
                                  className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium text-primary hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                  <MessagesSquare className="h-3.5 w-3.5" aria-hidden="true" />
                                  Interview
                                  <span className="sr-only">prep for {m.job.title}</span>
                                </Link>
                              )}
                            </div>
                          </Card>
                        </MotionLi>
                      ))}
                    </ul>
                  )}
                </section>
              );
            })}
          </div>
        </LayoutGroup>
      )}
      <JobDrawer
        open={openId !== null}
        match={detail.data ?? items.find((m) => m.id === openId) ?? null}
        loading={detail.isPending}
        onClose={() => setOpenId(null)}
      />
    </div>
  );
}
