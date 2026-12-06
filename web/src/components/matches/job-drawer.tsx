"use client";

import { CheckCircle2, ExternalLink, MessagesSquare, Sparkles, Wand2 } from "lucide-react";
import Link from "next/link";

import { DecodedPosting, SalaryBadge } from "@/components/matches/decoded-posting";
import { MatchNotes } from "@/components/matches/match-notes";
import { QualityBadge, ScoreBreakdownBars, ScoreRing } from "@/components/matches/score-visuals";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import type { MatchItem, SkillGap } from "@/lib/api-types";
import { timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";

const IMPORTANCE_STYLE: Record<SkillGap["importance"], string> = {
  high: "bg-danger-soft text-danger",
  medium: "bg-warning-soft text-warning",
  low: "bg-muted text-muted-foreground",
};

/** Right-side drawer with the full posting, why-fit, skill-gap checklist, and score breakdown. */
export function JobDrawer({
  match,
  open,
  onClose,
  loading,
  onExplain,
  explaining,
  readOnly = false,
}: {
  match: MatchItem | null;
  open: boolean;
  onClose: () => void;
  loading?: boolean;
  onExplain?: (match: MatchItem) => void;
  explaining?: boolean;
  /** Hide notes and the applied date (public demo). */
  readOnly?: boolean;
}) {
  const job = match?.job;
  const posted = job ? timeAgo(job.postedAt) : null;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      variant="drawer"
      title={job?.title ?? "Job details"}
      description={job ? `${job.company}${job.location ? ` · ${job.location}` : ""}` : undefined}
    >
      {match && job && (
        <div className="space-y-6 p-5">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-start gap-3">
              <div className="flex flex-col items-center gap-1">
                <ScoreRing score={match.score} size={64} />
                <span className="text-xs text-muted-foreground" aria-hidden="true">
                  Fit
                </span>
              </div>
              {match.meaningScore !== null && (
                <div className="flex flex-col items-center gap-1">
                  <ScoreRing score={match.meaningScore} size={64} label="Meaning match" />
                  <span className="text-xs text-muted-foreground" aria-hidden="true">
                    Meaning
                  </span>
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {job.isRemote && <Badge variant="accent">Remote</Badge>}
              <SalaryBadge job={job} />
              {job.employmentType && <Badge variant="outline">{job.employmentType}</Badge>}
              {posted && <span className="text-xs text-muted-foreground">Posted {posted}</span>}
              <QualityBadge flags={job.flags} qualityScore={job.qualityScore} />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <a
              href={job.applyUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              Apply on company site
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
              <span className="sr-only">(opens in a new tab)</span>
            </a>
            {!readOnly && (
              <Link
                href={`/app/tailor/${match.id}`}
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-border bg-card px-4 text-sm font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                <Wand2 className="h-4 w-4" aria-hidden="true" />
                Tailor my resume
              </Link>
            )}
            {!readOnly && (match.status === "saved" || match.status === "applied") && (
              <Link
                href={`/app/interview/${match.id}`}
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-border bg-card px-4 text-sm font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                <MessagesSquare className="h-4 w-4" aria-hidden="true" />
                Interview prep
              </Link>
            )}
          </div>

          {/* The demo has no account, so nothing to save notes to. */}
          {!readOnly && <MatchNotes key={match.id} match={match} />}

          <section aria-labelledby="why-fit-h">
            <h3 id="why-fit-h" className="text-sm font-semibold">
              Why it fits
            </h3>
            {match.explanation ? (
              <div className="mt-2 space-y-3">
                <p className="flex gap-2 rounded-lg bg-muted p-3 text-sm">
                  <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                  {match.explanation.summary}
                </p>
                <ul className="space-y-2">
                  {match.explanation.why_fit.map((w) => (
                    <li key={w} className="flex gap-2 text-sm">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
                      {w}
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <div className="mt-2 flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-border p-3">
                <p className="text-sm text-muted-foreground">No AI explanation yet for this job.</p>
                {onExplain && (
                  <Button size="sm" variant="outline" onClick={() => onExplain(match)} disabled={explaining}>
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                    {explaining ? "Explaining…" : "Explain this match"}
                  </Button>
                )}
              </div>
            )}
          </section>

          {match.explanation && match.explanation.gaps.length > 0 && (
            <section aria-labelledby="gaps-h">
              <h3 id="gaps-h" className="text-sm font-semibold">
                Skill gaps to review
              </h3>
              <ul className="mt-2 space-y-2">
                {match.explanation.gaps.map((g) => (
                  <li key={g.skill} className="rounded-lg border border-border p-3">
                    <label className="flex cursor-pointer items-start gap-3">
                      <input type="checkbox" className="mt-1 h-4 w-4 accent-[var(--primary)]" />
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-medium">{g.skill}</span>
                          <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium capitalize", IMPORTANCE_STYLE[g.importance])}>
                            {g.importance} importance
                          </span>
                        </span>
                        <span className="mt-1 block text-sm text-muted-foreground">{g.suggestion}</span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <DecodedPosting decoding={job.decoding} loading={loading} />

          <section aria-labelledby="breakdown-h">
            <h3 id="breakdown-h" className="text-sm font-semibold">
              Score breakdown
            </h3>
            <p className="mb-3 text-xs text-muted-foreground">
              Rule-based ranking, no AI: {Math.round(match.score)} of 100 points.
            </p>
            <ScoreBreakdownBars breakdown={match.scoreBreakdown} />
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
              {match.meaningScore !== null ? (
                <>
                  <span className="font-medium text-foreground">Meaning match: {Math.round(match.meaningScore)} of 100.</span>{" "}
                  How close this posting is in meaning to your roles, skills and own words, measured with AI embeddings. It
                  can see related skills the fixed skill list misses, such as FastAPI for Python work. It is shown for
                  comparison and does not change the ranking.
                </>
              ) : (
                <>No meaning match yet: this posting or your profile has not been embedded. It does not affect the ranking.</>
              )}{" "}
              <Link href="/report-card#matching" className="underline underline-offset-2 hover:text-foreground">
                How the two compare
              </Link>
            </p>
          </section>

          {job.skills.length > 0 && (
            <section aria-labelledby="skills-h">
              <h3 id="skills-h" className="text-sm font-semibold">
                Skills in this posting
              </h3>
              <ul className="mt-2 flex flex-wrap gap-1.5">
                {job.skills.map((s) => (
                  <li key={s} className="rounded-md bg-muted px-2 py-0.5 text-xs">
                    {s}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section aria-labelledby="desc-h">
            <h3 id="desc-h" className="text-sm font-semibold">
              Full description
            </h3>
            {loading && !job.descriptionText ? (
              <div className="mt-2 space-y-2">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-11/12" />
                <Skeleton className="h-4 w-4/5" />
              </div>
            ) : (
              <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-muted-foreground">
                {job.descriptionText || "The description could not be loaded."}
              </p>
            )}
          </section>
        </div>
      )}
    </Dialog>
  );
}
