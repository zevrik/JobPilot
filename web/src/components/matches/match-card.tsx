"use client";

import { Bookmark, BookmarkCheck, MapPin, Sparkles, Wifi, X } from "lucide-react";

import { SalaryBadge, SignalChips } from "@/components/matches/decoded-posting";
import { MeaningCaption, QualityBadge, ScoreRing } from "@/components/matches/score-visuals";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { MatchItem } from "@/lib/api-types";
import { matchedSkills, timeAgo } from "@/lib/format";

export interface MatchCardActions {
  onOpen: (match: MatchItem) => void;
  onSave?: (match: MatchItem) => void;
  onDismiss?: (match: MatchItem) => void;
  onExplain?: (match: MatchItem) => void;
  explainingId?: number | null;
  busyId?: number | null;
}

/** Ranked job card: fit score, badges, matched skills, quality, AI summary, and actions. */
export function MatchCard({
  match,
  rank,
  targets,
  actions,
  readOnly = false,
}: {
  match: MatchItem;
  rank: number;
  targets: Set<string>;
  actions: MatchCardActions;
  readOnly?: boolean;
}) {
  const { job } = match;
  const posted = timeAgo(job.postedAt);
  const skills = matchedSkills(job.skills, targets);
  const saved = match.status === "saved";
  const titleId = `match-${match.id}-title`;

  return (
    <Card className="p-4 sm:p-5" aria-labelledby={titleId} role="article">
      <div className="flex gap-4">
        <div className="flex shrink-0 flex-col items-center gap-1">
          <ScoreRing score={match.score} />
          <MeaningCaption value={match.meaningScore} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
            <div className="min-w-0">
              <p className="text-xs font-medium text-muted-foreground">#{rank}</p>
              <h3 id={titleId} className="text-base font-semibold leading-snug">
                <button
                  type="button"
                  onClick={() => actions.onOpen(match)}
                  className="text-left hover:underline focus-visible:rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {job.title}
                </button>
              </h3>
              <p className="text-sm text-muted-foreground">{job.company}</p>
            </div>
            <QualityBadge flags={job.flags} qualityScore={job.qualityScore} />
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {job.location && (
              <Badge variant="outline" className="max-w-full gap-1 font-normal">
                <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span className="truncate">{job.location}</span>
              </Badge>
            )}
            {job.isRemote && (
              <Badge variant="accent" className="gap-1">
                <Wifi className="h-3 w-3" aria-hidden="true" />
                Remote
              </Badge>
            )}
            <SalaryBadge job={job} />
            {posted && <span className="text-xs text-muted-foreground">Posted {posted}</span>}
          </div>

          <SignalChips decoded={job.decoded} />

          {skills.length > 0 && (
            <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Matched skills">
              {skills.map((s) => (
                <li key={s} className="rounded-md bg-success-soft px-2 py-0.5 text-xs font-medium text-success">
                  {s}
                </li>
              ))}
            </ul>
          )}

          {match.explanation && (
            <p className="mt-3 flex gap-2 rounded-lg bg-muted p-3 text-sm">
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              <span>{match.explanation.summary}</span>
            </p>
          )}

          {match.filterOverride && match.filterReason && (
            <p className="mt-2 text-xs text-muted-foreground">Shown anyway · {match.filterReason}</p>
          )}

          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => actions.onOpen(match)}>
              View details
            </Button>
            {!readOnly && (
              <>
                <Button
                  size="sm"
                  variant={saved ? "secondary" : "outline"}
                  onClick={() => actions.onSave?.(match)}
                  disabled={actions.busyId === match.id}
                  aria-pressed={saved}
                >
                  {saved ? <BookmarkCheck className="h-4 w-4" aria-hidden="true" /> : <Bookmark className="h-4 w-4" aria-hidden="true" />}
                  {saved ? "Saved" : "Save"}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => actions.onDismiss?.(match)}
                  disabled={actions.busyId === match.id}
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                  Dismiss
                </Button>
                {!match.explanation && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => actions.onExplain?.(match)}
                    disabled={actions.explainingId === match.id}
                  >
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                    {actions.explainingId === match.id ? "Explaining…" : "Explain"}
                  </Button>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </Card>
  );
}
