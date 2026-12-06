"use client";

import { Check, History, Lightbulb, Loader2, RotateCcw, ThumbsDown } from "lucide-react";
import { AnimatePresence, m } from "motion/react";
import Link from "next/link";
import { useState } from "react";

import { JobDrawer } from "@/components/matches/job-drawer";
import { listItemMotion } from "@/components/motion/primitives";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import {
  useLearnAnalysis,
  useLearnDecision,
  useLearnStatus,
  useMatchDetail,
  usePreferences,
  useUndoLearnDecision,
} from "@/lib/api-client";
import type { LearnDecision, LearnSuggestion } from "@/lib/api-types";
import {
  changeLabel,
  choicesNeeded,
  decisionLabel,
  evidenceText,
  impactText,
  isChangeSet,
  isExclusionKind,
} from "@/lib/learn";

function Progress({ have, min }: { have: number; min: number }) {
  const pct = Math.min(100, Math.round((have / min) * 100));
  const left = choicesNeeded(have, 0, min);
  return (
    <div className="mt-4">
      <div className="flex items-center justify-between text-sm">
        <span id="learn-progress-label">
          {have} of {min} choices
        </span>
        <span className="text-muted-foreground">{left} to go</span>
      </div>
      <div
        className="mt-2 h-2.5 overflow-hidden rounded-full border border-border bg-muted"
        role="progressbar"
        aria-labelledby="learn-progress-label"
        aria-valuemin={0}
        aria-valuemax={min}
        aria-valuenow={have}
      >
        <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-3 text-sm text-muted-foreground">
        Save or dismiss {left} more {left === 1 ? "job" : "jobs"} on{" "}
        <Link href="/app/matches" className="font-medium text-foreground underline underline-offset-4">
          Matches
        </Link>{" "}
        and JobPilot will look for patterns, such as words in the jobs you keep dismissing.
      </p>
    </div>
  );
}

function SuggestionCard({
  s,
  busy,
  onDecide,
  onOpenJob,
}: {
  s: LearnSuggestion;
  busy: "applied" | "rejected" | null;
  onDecide: (decision: "applied" | "rejected") => void;
  onOpenJob: (matchId: number) => void;
}) {
  const exclusion = isExclusionKind(s.change.kind);
  return (
    <m.li {...listItemMotion()} className="rounded-lg border border-border p-4">
      <p className="text-sm font-semibold">{changeLabel(s.change)}</p>
      <p className="mt-1 text-sm">{s.insight}</p>
      <ul className="mt-2 space-y-0.5 text-xs text-muted-foreground">
        <li>{evidenceText(s.change.kind, s.evidence)}</li>
        <li>{impactText(s.change.kind, s.impact)}</li>
      </ul>
      {s.jobs.length > 0 && (
        <details className="mt-2 text-sm">
          <summary className="cursor-pointer text-xs font-medium underline-offset-4 hover:underline">
            See the {exclusion ? "dismissed" : "saved"} jobs behind this
          </summary>
          <ul className="mt-2 space-y-1">
            {s.jobs.map((j) => (
              <li key={j.matchId}>
                <button
                  type="button"
                  className="text-left text-sm underline-offset-4 hover:underline"
                  onClick={() => onOpenJob(j.matchId)}
                >
                  {j.title} <span className="text-muted-foreground">at {j.company}</span>
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" onClick={() => onDecide("applied")} disabled={busy !== null}>
          {busy === "applied" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Check className="h-4 w-4" aria-hidden="true" />}
          Apply
        </Button>
        <Button size="sm" variant="outline" onClick={() => onDecide("rejected")} disabled={busy !== null}>
          <ThumbsDown className="h-4 w-4" aria-hidden="true" />
          Not for me
        </Button>
      </div>
    </m.li>
  );
}

function HistoryList({ items }: { items: LearnDecision[] }) {
  const undo = useUndoLearnDecision();
  const { toast } = useToast();
  if (items.length === 0) return null;
  return (
    <details className="mt-5 border-t border-border pt-4">
      <summary className="flex cursor-pointer items-center gap-2 text-sm font-medium">
        <History className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        Your decisions ({items.length})
      </summary>
      <ul className="mt-3 space-y-2">
        {items.map((d) => (
          <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="min-w-0">
              {changeLabel(d)}{" "}
              <Badge variant={d.decision === "applied" ? "success" : "outline"} className="ml-1">
                {decisionLabel(d.decision)}
              </Badge>
            </span>
            <Button
              size="sm"
              variant="ghost"
              disabled={undo.isPending}
              onClick={() =>
                undo.mutate(d.id, {
                  onSuccess: () =>
                    toast({
                      kind: "success",
                      title: d.decision === "applied" ? "Change undone" : "Allowed again",
                      description:
                        d.decision === "applied"
                          ? "Your preferences are back as they were. Re-ranking your matches."
                          : "JobPilot may suggest this again.",
                    }),
                })
              }
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              {d.decision === "applied" ? "Undo" : "Allow again"}
              <span className="sr-only">: {changeLabel(d)}</span>
            </Button>
          </li>
        ))}
      </ul>
    </details>
  );
}

/**
 * Suggestions learned from the user's saves and dismissals. Nothing changes until the user presses Apply, and every
 * applied change can be undone from the history below.
 */
export function LearnPanel() {
  const status = useLearnStatus();
  const prefs = usePreferences();
  const choices = status.data?.choices;
  const min = status.data?.minChoices ?? 20;
  const have = choices ? choices.liked + choices.passed : 0;
  const ready = Boolean(choices) && have >= min;
  const analysis = useLearnAnalysis(ready);
  const decide = useLearnDecision();
  const { toast } = useToast();
  const [openId, setOpenId] = useState<number | null>(null);
  const detail = useMatchDetail(openId);

  const suggestions = (analysis.data?.suggestions ?? []).filter((s) => !isChangeSet(prefs.data?.parsed, s.change));
  const busyFor = (s: LearnSuggestion) =>
    decide.isPending && decide.variables?.kind === s.change.kind && decide.variables.value === s.change.value
      ? decide.variables.decision
      : null;

  const onDecide = (s: LearnSuggestion, decision: "applied" | "rejected") =>
    decide.mutate(
      { ...s.change, decision },
      {
        onSuccess: () =>
          toast(
            decision === "applied"
              ? { kind: "success", title: "Preferences updated", description: `${changeLabel(s.change)}. Re-ranking your matches.` }
              : { kind: "info", title: "Got it", description: "JobPilot will not suggest this again." },
          ),
      },
    );

  return (
    <Card id="learn" className="scroll-mt-20 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Lightbulb className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
          <h2 className="text-base font-semibold">Learned from your choices</h2>
        </div>
        <div className="flex gap-2">
          {analysis.data?.simulated && <Badge variant="warning">Simulated AI</Badge>}
          {analysis.data?.source === "rules" && <Badge variant="outline">Rules only</Badge>}
        </div>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">
        JobPilot compares the jobs you save with the ones you dismiss and suggests changes to your filters. Nothing changes
        until you press Apply.
      </p>

      {status.isPending ? (
        <Skeleton className="mt-4 h-16 w-full" />
      ) : status.isError ? (
        <p className="mt-4 text-sm text-danger" role="alert">
          Could not load your choices. {status.error.message}
        </p>
      ) : !ready ? (
        <Progress have={have} min={min} />
      ) : (
        <div className="mt-4" aria-live="polite" aria-busy={analysis.isFetching}>
          {analysis.isPending ? (
            <div className="space-y-2">
              <p className="text-sm text-muted-foreground">Looking for patterns in your {have} choices…</p>
              <Skeleton className="h-24 w-full" />
            </div>
          ) : analysis.isError ? (
            <div className="space-y-2" role="alert">
              <p className="text-sm text-danger">Could not look for patterns. {analysis.error.message}</p>
              <Button size="sm" variant="outline" onClick={() => analysis.refetch()}>
                Try again
              </Button>
            </div>
          ) : (
            <>
              {analysis.data.notice && <p className="mb-3 text-sm text-muted-foreground">{analysis.data.notice}</p>}
              {suggestions.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {analysis.data.signalsFound === 0
                    ? "No clear patterns yet: the jobs you save and dismiss look alike so far. Keep going and check back."
                    : "No new suggestions. You have decided on everything JobPilot found so far."}
                </p>
              ) : (
                // A decided suggestion fades out and the rest slide up.
                <ul className="space-y-3" aria-label="Suggested changes">
                  <AnimatePresence initial={false}>
                    {suggestions.map((s) => (
                      <SuggestionCard
                        key={`${s.change.kind}:${s.change.value}`}
                        s={s}
                        busy={busyFor(s)}
                        onDecide={(d) => onDecide(s, d)}
                        onOpenJob={setOpenId}
                      />
                    ))}
                  </AnimatePresence>
                </ul>
              )}
              <p className="mt-3 text-xs text-muted-foreground">
                Based on your {analysis.data.choices.liked} saved or applied and {analysis.data.choices.passed} dismissed
                jobs. Counts are measured by JobPilot{analysis.data.source === "ai" ? "; the AI only picks and words the patterns" : ""}.
              </p>
            </>
          )}
        </div>
      )}

      <HistoryList items={status.data?.history ?? []} />

      <JobDrawer open={openId !== null} match={detail.data ?? null} loading={detail.isPending} onClose={() => setOpenId(null)} />
    </Card>
  );
}
