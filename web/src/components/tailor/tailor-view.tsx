"use client";

import {
  ArrowLeft,
  CheckCircle2,
  Copy,
  FileText,
  Loader2,
  MinusCircle,
  Sparkles,
  TriangleAlert,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { m } from "motion/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { EmptyState, ErrorState, PageHeader } from "@/components/layout/page-parts";
import { CountUp, ENTER, FadeIn, staggerDelay } from "@/components/motion/primitives";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { ApiError, useMatchDetail, useResumes, useTailoring, useTailorResume } from "@/lib/api-client";
import type { TailoredBullet, TailorIssue, TailorResult } from "@/lib/api-types";
import { timeAgo } from "@/lib/format";
import { highlightSegments, type HighlightMark } from "@/lib/highlight";
import { cn } from "@/lib/utils";

type DisplayStatus = "verified" | "check" | "unsupported" | "unchanged";

const STATUS: Record<DisplayStatus, { label: string; icon: LucideIcon; tone: string }> = {
  verified: { label: "Verified", icon: CheckCircle2, tone: "text-success" },
  check: { label: "Check this", icon: TriangleAlert, tone: "text-warning" },
  unsupported: { label: "Not in your resume", icon: XCircle, tone: "text-danger" },
  unchanged: { label: "No change needed", icon: MinusCircle, tone: "text-muted-foreground" },
};

// Flags also differ by underline style, so they do not rely on colour alone.
const MARK_CLASS: Record<HighlightMark, string> = {
  keyword: "rounded bg-accent px-0.5 text-accent-foreground",
  elsewhere: "rounded bg-warning-soft px-0.5 text-warning underline decoration-dotted underline-offset-2",
  nowhere: "rounded bg-danger-soft px-0.5 text-danger underline decoration-wavy underline-offset-2",
};

const SECTION_LABEL: Record<TailoredBullet["section"], string> = {
  summary: "Summary",
  experience: "Experience",
  projects: "Projects",
  other: "Other",
};

const displayStatus = (b: TailoredBullet): DisplayStatus => (b.changed ? b.status : "unchanged");

function issueText(issue: TailorIssue): string {
  if (issue.kind === "ai") {
    return issue.where === "nowhere"
      ? "The AI fact-check found no support for this in your resume"
      : "Your resume says this elsewhere, not in this bullet: check it applies here";
  }
  const what = { number: "This number", name: "This name", skill: "This skill", leadership: "This role or responsibility" }[issue.kind];
  return issue.where === "nowhere"
    ? `${what} is not in your resume`
    : `${what} is in your resume, but not in this bullet: check it applies here`;
}

function Highlighted({ bullet }: { bullet: TailoredBullet }) {
  const phrases = [
    ...bullet.jobKeywords.map((phrase) => ({ phrase, mark: "keyword" as const })),
    ...bullet.issues.map((i) => ({ phrase: i.phrase, mark: i.where })),
  ];
  return (
    <>
      {highlightSegments(bullet.rewritten, phrases).map((s, i) =>
        s.mark ? (
          <mark key={i} className={MARK_CLASS[s.mark]}>
            {s.text}
          </mark>
        ) : (
          <span key={i}>{s.text}</span>
        ),
      )}
    </>
  );
}

function useCopy() {
  const { toast } = useToast();
  return async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast({ kind: "success", title: `${what} copied` });
    } catch {
      toast({ kind: "error", title: "Could not copy", description: "Your browser blocked the clipboard. Select the text and copy it instead." });
    }
  };
}

function BulletCard({ bullet }: { bullet: TailoredBullet }) {
  const copy = useCopy();
  const status = displayStatus(bullet);
  const { label, icon: Icon, tone } = STATUS[status];
  const where = [SECTION_LABEL[bullet.section], bullet.context].filter(Boolean).join(" · ");

  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={cn("inline-flex items-center gap-1.5 text-sm font-semibold", tone)}>
          <Icon className="h-4 w-4" aria-hidden="true" />
          {label}
        </p>
        <p className="min-w-0 truncate text-xs text-muted-foreground">{where}</p>
      </div>

      {bullet.changed ? (
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Original</p>
            <p className="mt-1 text-sm text-muted-foreground">{bullet.original}</p>
          </div>
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Tailored</p>
            <p className="mt-1 text-sm leading-relaxed">
              <Highlighted bullet={bullet} />
            </p>
          </div>
        </div>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">{bullet.original}</p>
      )}

      {bullet.issues.length > 0 && (
        <ul className="mt-3 space-y-1.5 border-t border-border pt-3">
          {bullet.issues.map((issue) => (
            <li key={`${issue.source}-${issue.phrase}`} className="flex gap-2 text-sm">
              {issue.where === "nowhere" ? (
                <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" aria-hidden="true" />
              ) : (
                <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
              )}
              <span>
                <strong className="font-medium">“{issue.phrase}”</strong>: {issueText(issue)}
                <span className="text-muted-foreground"> ({issue.source === "ai" ? "AI check" : "rule check"})</span>
              </span>
            </li>
          ))}
        </ul>
      )}

      {bullet.changed && (
        <div className="mt-3 flex flex-wrap gap-2">
          {status === "unsupported" ? (
            <Button size="sm" variant="outline" onClick={() => copy(bullet.original, "Original bullet")}>
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              Copy original
            </Button>
          ) : (
            <Button size="sm" variant="outline" onClick={() => copy(bullet.rewritten, "Tailored bullet")}>
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              Copy tailored
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}

function ResultView({ result }: { result: TailorResult }) {
  const copy = useCopy();
  const verified = result.bullets.filter((b) => b.changed && b.status === "verified");
  const changed = result.bullets.filter((b) => b.changed).length;
  const simulated = result.models.tailor === "mock";
  const stats: { key: DisplayStatus; count: number }[] = [
    { key: "verified", count: result.stats.verified },
    { key: "check", count: result.stats.check },
    { key: "unsupported", count: result.stats.unsupported },
    { key: "unchanged", count: result.stats.unchanged },
  ];

  return (
    <FadeIn className="space-y-4">
      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold">Fact-check</h2>
          {simulated && (
            <Badge variant="outline" title="No Gemini key in this environment: a simple stand-in writes the rewrites. The fact-check rules are real.">
              Simulated AI
            </Badge>
          )}
        </div>
        <ul className="mt-3 flex flex-wrap gap-2" aria-label="Fact-check results">
          {stats.map(({ key, count }) => {
            const { label, icon: Icon, tone } = STATUS[key];
            return (
              <li key={key} className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1 text-sm">
                <Icon className={cn("h-4 w-4", tone)} aria-hidden="true" />
                <CountUp value={count} duration={0.6} className="font-semibold tabular-nums" />
                <span className="text-muted-foreground">{label.toLowerCase()}</span>
              </li>
            );
          })}
        </ul>
        <p className="mt-3 text-sm text-muted-foreground">
          {result.bulletsFound > result.bullets.length
            ? `Rewrote ${changed} of the ${result.bullets.length} bullet points in “${result.resumeName}” most relevant to this job (it has ${result.bulletsFound}).`
            : `Rewrote ${changed} of the ${result.bullets.length} bullet points in “${result.resumeName}”.`}{" "}
          Rewritten by{" "}
          {simulated ? "simulated AI" : result.models.tailor}; checked by rules
          {result.models.verify ? ` and a second AI request (${result.models.verify === "mock" ? "simulated" : result.models.verify})` : ""}.
          Tailored {timeAgo(result.createdAt)}.
        </p>
        {result.notice && (
          <p className="mt-2 flex gap-2 text-sm text-warning" role="status">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            {result.notice}
          </p>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          <Button
            onClick={() => copy(verified.map((b) => b.rewritten).join("\n"), `${verified.length} verified bullet${verified.length === 1 ? "" : "s"}`)}
            disabled={verified.length === 0}
          >
            <Copy className="h-4 w-4" aria-hidden="true" />
            Copy verified bullets ({verified.length})
          </Button>
        </div>
      </Card>

      <div className="flex flex-wrap gap-x-4 gap-y-1 px-1 text-xs text-muted-foreground" aria-hidden="true">
        <span>
          <mark className={MARK_CLASS.keyword}>word</mark> from the job posting
        </span>
        <span>
          <mark className={MARK_CLASS.elsewhere}>word</mark> elsewhere in your resume
        </span>
        <span>
          <mark className={MARK_CLASS.nowhere}>word</mark> not in your resume
        </span>
      </div>

      <ol className="space-y-3" aria-label="Bullet points">
        {result.bullets.map((b, i) => (
          <m.li key={b.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ ...ENTER, delay: 0.1 + staggerDelay(i) }}>
            <BulletCard bullet={b} />
          </m.li>
        ))}
      </ol>

      <details className="rounded-xl border border-border bg-card p-4 text-sm">
        <summary className="cursor-pointer font-medium">How the fact-check works</summary>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-muted-foreground">
          <li>
            <strong className="text-foreground">Rules, no AI.</strong> Every number, skill, tool or name, and every leadership
            word (led, managed, senior…) in a rewrite must already be in the original bullet. If it is elsewhere in your resume,
            the bullet is marked “check this”; if it is nowhere in your resume, it is marked red.
          </li>
          <li>
            <strong className="text-foreground">A second AI request</strong> reads your whole resume and lists claims the original
            bullet does not make, such as an invented result or a dropped “helped”.
          </li>
          <li>
            Red bullets keep your original wording, and only verified bullets are included in “Copy verified bullets”. Your resume
            itself is never changed.
          </li>
        </ol>
      </details>
    </FadeIn>
  );
}

/** Tailor a saved resume to one job: AI rewrite of the most relevant bullets, with every change fact-checked. */
export function TailorView({ matchId }: { matchId: number }) {
  const router = useRouter();
  const match = useMatchDetail(matchId);
  const resumes = useResumes();
  const [picked, setPicked] = useState<number | null>(null);
  const list = resumes.data?.resumes ?? [];
  const resumeId = picked ?? list.find((r) => r.active)?.id ?? list[0]?.id ?? null;
  const saved = useTailoring(matchId, resumeId);
  const tailor = useTailorResume(matchId);

  const result = saved.data ?? null;
  const running = tailor.isPending;
  const error = tailor.isError && tailor.variables === resumeId ? tailor.error : null;
  const job = match.data?.job;
  const goBack = () => (window.history.length > 1 ? router.back() : router.push("/app/matches"));

  const header = (
    <>
      <Button variant="ghost" size="sm" className="-ml-2 mb-2" onClick={goBack}>
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back
      </Button>
      <PageHeader
        title="Tailor your resume"
        description={
          job ? (
            <>
              For <strong className="font-medium text-foreground">{job.title}</strong> at {job.company}. AI rewrites your most
              relevant bullet points for this job, then every change is fact-checked against your resume.
            </>
          ) : (
            "AI rewrites your most relevant bullet points for this job, then every change is fact-checked against your resume."
          )
        }
      />
    </>
  );

  if (match.isError) {
    const gone = match.error instanceof ApiError && match.error.status === 404;
    return (
      <div>
        {header}
        <ErrorState
          message={gone ? "This job is no longer in your matches." : "Could not load this job."}
          onRetry={gone ? undefined : () => match.refetch()}
        />
      </div>
    );
  }

  if (resumes.isPending) {
    return (
      <div>
        {header}
        <Skeleton className="h-32 w-full" />
      </div>
    );
  }

  if (list.length === 0) {
    return (
      <div>
        {header}
        <EmptyState
          icon={FileText}
          title="Upload a resume first"
          description="Tailoring rewrites the bullet points of one of your saved resumes for this job."
          action={
            <Link href="/app/resume" className="text-sm font-medium text-primary hover:underline">
              Go to Resume
            </Link>
          }
        />
      </div>
    );
  }

  const errorMessage = error instanceof ApiError ? error.message : "Could not tailor your resume. Try again.";
  const canRetry = !(error instanceof ApiError) || error.status >= 500;

  return (
    <div className="space-y-4">
      {header}

      <Card className="p-5">
        <fieldset disabled={running}>
          <legend className="text-sm font-semibold">Resume to tailor</legend>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            {list.map((r) => {
              const isSel = r.id === resumeId;
              return (
                <label
                  key={r.id}
                  className={cn(
                    "flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors focus-within:ring-2 focus-within:ring-ring",
                    isSel ? "border-primary bg-accent" : "border-border",
                  )}
                >
                  <input
                    type="radio"
                    name="tailor-resume"
                    className="mt-1 accent-primary"
                    checked={isSel}
                    onChange={() => setPicked(r.id)}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="truncate font-medium">{r.name}</span>
                      {r.active && <Badge variant="accent">In use</Badge>}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {r.chars.toLocaleString()} characters · added {timeAgo(r.createdAt)}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>

        {saved.isPending ? (
          <Skeleton className="mt-4 h-10 w-48" />
        ) : (
          (!result || result.verifySkipped) && (
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <Button onClick={() => resumeId !== null && tailor.mutate(resumeId)} disabled={running || resumeId === null}>
                {running ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Sparkles className="h-4 w-4" aria-hidden="true" />}
                {result?.verifySkipped ? "Run the fact-check again" : "Tailor with AI"}
              </Button>
              <p className="text-xs text-muted-foreground">Uses up to 2 of your daily AI requests. The result is saved, so coming back is free.</p>
            </div>
          )
        )}
      </Card>

      {running && (
        <FadeIn>
          <Card className="p-5" role="status" aria-live="polite">
            <p className="flex items-center gap-2 text-sm font-medium">
              <Loader2 className="h-4 w-4 animate-spin text-primary" aria-hidden="true" />
              Tailoring your resume…
            </p>
            <ol className="mt-3 list-decimal space-y-1 pl-9 text-sm text-muted-foreground">
              <li>Finding the bullet points most relevant to this job</li>
              <li>Rewriting them for the job, without adding facts</li>
              <li>Fact-checking every change against your resume</li>
            </ol>
            <p className="mt-3 text-xs text-muted-foreground">Usually a few seconds; up to a minute when the AI is busy.</p>
          </Card>
        </FadeIn>
      )}

      {error && !running && (
        <ErrorState message={errorMessage} onRetry={canRetry && resumeId !== null ? () => tailor.mutate(resumeId) : undefined} />
      )}

      {saved.isError && <ErrorState message="Could not load the saved result." onRetry={() => saved.refetch()} />}

      {result && !running && <ResultView result={result} />}
    </div>
  );
}
