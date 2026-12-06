"use client";

import {
  Bot,
  CheckCircle2,
  CircleStop,
  Eraser,
  FileSearch,
  GitCompareArrows,
  Loader2,
  Search,
  SendHorizontal,
  ShieldCheck,
  Sparkles,
  TriangleAlert,
  Wand2,
  type LucideIcon,
} from "lucide-react";
import { m } from "motion/react";
import Link from "next/link";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";

import { ErrorState, PageHeader } from "@/components/layout/page-parts";
import { JobDrawer } from "@/components/matches/job-drawer";
import { ENTER, staggerDelay } from "@/components/motion/primitives";
import { useAuth } from "@/components/providers/auth-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/input";
import { ApiError, askJobPilot, useMatchDetail } from "@/lib/api-client";
import { ASK_STORE_PREFIX } from "@/lib/ask-history";
import type {
  AgentGrounding,
  AgentJob,
  AgentPick,
  AgentRun,
  AgentSearchArgs,
  AgentStep,
  AgentToolName,
  MatchStatus,
} from "@/lib/api-types";
import { formatSalary } from "@/lib/format";
import { QUESTION_MAX, QUESTION_MIN } from "@/lib/limits";

interface Turn {
  id: string;
  question: string;
  status: "running" | "done" | "error";
  steps: AgentStep[];
  run: AgentRun | null;
  error: string | null;
}

const EXAMPLES = [
  "Remote Python jobs paying over $120k that I haven't applied to: which one fits my resume best?",
  "Which of my top matches need the fewest new skills?",
  "What are the newest backend jobs that use my skills?",
  "Compare my saved jobs and tell me which to apply to first.",
];

const TOOL_META: Record<AgentToolName, { label: string; icon: LucideIcon }> = {
  search_jobs: { label: "Searched your matches", icon: Search },
  explain_match: { label: "Looked into one job", icon: FileSearch },
  compare_jobs: { label: "Compared jobs", icon: GitCompareArrows },
};

const STATUS_WORD: Record<MatchStatus, string> = { new: "New", saved: "Saved", applied: "Applied", dismissed: "Dismissed" };
const SORT_WORD = { score: "fit score", newest: "newest", salary: "salary" } as const;

// Finished questions survive a reload or a trip to another page (this tab only, per user; sign-out clears them).
const MAX_TURNS = 10;

function loadTurns(uid: string | undefined): Turn[] {
  if (!uid || typeof window === "undefined") return [];
  try {
    const parsed: unknown = JSON.parse(window.sessionStorage.getItem(ASK_STORE_PREFIX + uid) ?? "[]");
    return Array.isArray(parsed) ? (parsed as Turn[]).filter((t) => t.status !== "running").slice(0, MAX_TURNS) : [];
  } catch {
    return [];
  }
}

function saveTurns(uid: string | undefined, turns: Turn[]): void {
  if (!uid) return;
  try {
    const finished = turns.filter((t) => t.status !== "running").slice(0, MAX_TURNS);
    window.sessionStorage.setItem(ASK_STORE_PREFIX + uid, JSON.stringify(finished));
  } catch {
    // Storage full or blocked: the conversation just will not survive a reload.
  }
}

/** A unique id for a new question (called from event handlers, never during render). */
function newTurnId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

const formatMs = (ms: number) => (ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);

function statusChip(statuses: MatchStatus[]): string {
  const set = new Set(statuses);
  if (set.size === 4) return "Any status";
  if (set.size === 3 && !set.has("dismissed")) return "Not dismissed";
  if (set.size === 2 && set.has("new") && set.has("saved")) return "Not applied yet";
  return statuses.map((s) => STATUS_WORD[s]).join(" + ");
}

/** The search filters a step used, as short chips. */
function searchChips(s: AgentSearchArgs): string[] {
  const chips: string[] = [];
  if (s.keywords) chips.push(`"${s.keywords}"`);
  if (s.remoteOnly) chips.push("Remote only");
  if (s.minSalary !== null) chips.push(`Salary ≥ ${s.currency ?? ""} ${s.minSalary.toLocaleString("en-US")}`);
  chips.push(statusChip(s.statuses));
  if (s.minScore > 0) chips.push(`Fit ≥ ${s.minScore}`);
  if (s.includeFilteredOut) chips.push("Includes filtered out");
  chips.push(`By ${SORT_WORD[s.sort]}`);
  return chips;
}

/** Pretty-print the JSON the model received; fall back to the raw text if it was cut short. */
function prettyRaw(raw: string): string {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

/** "Remote · Canada", "Remote, Canada" (the location already says remote), "Berlin", or "Location not listed". */
function placeLabel(job: AgentJob): string {
  const location = job.location ?? "";
  if (!job.isRemote) return location || "Location not listed";
  if (/remote/i.test(location)) return location;
  return location ? `Remote · ${location}` : "Remote";
}

function jobLabel(job: AgentJob): string {
  return `Open job #${job.id}: ${job.title} at ${job.company}, fit score ${Math.round(job.score)}`;
}

/** Answer text with each [#id] turned into a button that opens that job. */
function withJobLinks(text: string, jobs: Map<number, AgentJob>, onOpen: (id: number) => void): ReactNode[] {
  return text.split(/\[#(\d{1,12})\]/).map((part, i) => {
    if (i % 2 === 0) return <Fragment key={i}>{part}</Fragment>;
    const job = jobs.get(Number(part));
    if (!job) return <Fragment key={i}>#{part}</Fragment>;
    return (
      <button
        key={i}
        type="button"
        onClick={() => onOpen(job.id)}
        aria-label={jobLabel(job)}
        title={`${job.title} at ${job.company}`}
        className="mx-0.5 inline-flex rounded bg-accent px-1.5 align-baseline font-mono text-xs text-accent-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        #{job.id}
      </button>
    );
  });
}

/** A job a step returned. Its name comes from its own text (hidden words add the company and what the number is). */
function JobChip({ job, onOpen }: { job: AgentJob; onOpen: (id: number) => void }) {
  return (
    <button
      type="button"
      onClick={() => onOpen(job.id)}
      title={`${job.title} at ${job.company}`}
      className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-xs hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:max-w-[20rem]"
    >
      <span className="font-mono text-muted-foreground">#{job.id}</span>{" "}
      <span className="truncate">{job.title}</span>
      {/* Outside the truncated title: hidden text placed after a long title would widen the scroll pane. */}
      <span className="sr-only"> at {job.company}, fit score</span>{" "}
      <span className="shrink-0 font-semibold tabular-nums">{Math.round(job.score)}</span>
    </button>
  );
}

function StepItem({ step, onOpen }: { step: AgentStep; onOpen: (id: number) => void }) {
  const meta = TOOL_META[step.tool];
  const Icon = meta.icon;
  const chips = step.search ? searchChips(step.search) : step.matchIds.map((id) => `#${id}`);
  return (
    // Steps stream in one by one while the agent works; each fades in as it arrives.
    <m.li initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={ENTER} className="flex gap-3">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground">
        <Icon className="h-4 w-4" aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">
          <span className="text-muted-foreground">Step {step.index} · </span>
          {meta.label}
          <span className="ml-2 text-xs font-normal text-muted-foreground">
            {formatMs(step.ms)}
            {step.cacheHit ? " · from cache" : ""}
          </span>
        </p>
        <p className="mt-0.5 text-sm italic text-muted-foreground">{step.thought}</p>
        {chips.length > 0 && (
          <ul aria-label="What the tool was asked" className="mt-2 flex flex-wrap gap-1.5">
            {chips.map((chip) => (
              <li key={chip}>
                <Badge variant="secondary" className="font-normal">
                  {chip}
                </Badge>
              </li>
            ))}
          </ul>
        )}
        {step.error ? (
          <p className="mt-2 flex items-start gap-1.5 text-sm text-danger">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Tool error shown to the AI: {step.error}</span>
          </p>
        ) : (
          <p className="mt-2 text-sm">{step.summary}</p>
        )}
        {step.jobs.length > 0 && (
          <ul aria-label="Jobs this step returned" className="mt-2 flex flex-wrap gap-1.5">
            {step.jobs.map((job) => (
              <li key={job.id} className="max-w-full">
                <JobChip job={job} onOpen={onOpen} />
              </li>
            ))}
          </ul>
        )}
        <details className="mt-2 text-xs text-muted-foreground">
          <summary className="w-fit cursor-pointer select-none rounded hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            What the AI saw
          </summary>
          <pre className="app-scroll mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted p-3 font-mono text-[11px] leading-relaxed text-foreground">
            {prettyRaw(step.raw)}
          </pre>
        </details>
      </div>
    </m.li>
  );
}

function PickCard({
  rank,
  pick,
  jobs,
  onOpen,
}: {
  rank: number;
  pick: AgentPick;
  jobs: Map<number, AgentJob>;
  onOpen: (id: number) => void;
}) {
  const { job } = pick;
  const salary = formatSalary(job);
  const where = placeLabel(job);
  const tone = job.score >= 70 ? "success" : job.score >= 50 ? "accent" : "secondary";
  return (
    <m.li
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ ...ENTER, delay: 0.1 + staggerDelay(rank - 1, 0.06) }}
      className="rounded-lg border border-border p-3 sm:p-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold">
            <span className="text-muted-foreground">{rank}. </span>
            {job.title}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {job.company} · {where} · {salary ?? "Salary not published"} · <span className="font-mono">#{job.id}</span>
          </p>
        </div>
        <Badge variant={tone} className="shrink-0 tabular-nums">
          {Math.round(job.score)} fit
        </Badge>
      </div>
      <p className="mt-2 text-sm">{withJobLinks(pick.reason, jobs, onOpen)}</p>
      {job.yourSkills.length > 0 && (
        <p className="mt-1 text-xs text-muted-foreground">Your skills in this job: {job.yourSkills.join(", ")}</p>
      )}
      {job.hiddenReason && <p className="mt-1 text-xs text-warning">Hidden by your filters: {job.hiddenReason}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={() => onOpen(job.id)} aria-label={`View job #${job.id}: ${job.title}`}>
          View job
        </Button>
        <Link
          href={`/app/tailor/${job.id}`}
          aria-label={`Tailor my resume for #${job.id}: ${job.title}`}
          className="inline-flex h-9 items-center gap-2 rounded-lg border border-border bg-card px-3 text-xs font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
          Tailor my resume
        </Link>
      </div>
    </m.li>
  );
}

function GroundingNote({ grounding }: { grounding: AgentGrounding }) {
  const { cited, verified, removed } = grounding;
  return (
    <div className="mt-4 space-y-1 text-xs">
      {verified > 0 && (
        <p className="flex items-start gap-1.5 text-success">
          <ShieldCheck className="mt-px h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {verified === cited ? "Grounded: every" : `${verified} of ${cited}`} cited job came from the steps above, so
            each link is a real match of yours.
          </span>
        </p>
      )}
      {removed.length > 0 && (
        <p className="flex items-start gap-1.5 text-warning">
          <TriangleAlert className="mt-px h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Removed what the answer said about {removed.map((id) => `#${id}`).join(", ")}: the agent never looked{" "}
            {removed.length === 1 ? "that job" : "those jobs"} up, so it could not be checked.
          </span>
        </p>
      )}
      {cited === 0 && <p className="text-muted-foreground">The answer cites no jobs.</p>}
    </div>
  );
}

function AnswerView({ run, jobs, onOpen }: { run: AgentRun; jobs: Map<number, AgentJob>; onOpen: (id: number) => void }) {
  const { answer, usage } = run;
  return (
    <m.section
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={ENTER}
      aria-label="Answer"
      className="mt-5 border-t border-border pt-4"
    >
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <Sparkles className="h-4 w-4 text-accent-foreground" aria-hidden="true" />
        Answer
      </h3>
      {run.notice && (
        <p className="mt-2 flex items-start gap-1.5 text-xs text-warning">
          <TriangleAlert className="mt-px h-4 w-4 shrink-0" aria-hidden="true" />
          {run.notice}
        </p>
      )}
      <p className="mt-2 text-sm leading-relaxed">{withJobLinks(answer.summary, jobs, onOpen)}</p>
      {answer.picks.length > 0 && (
        <ol aria-label="Recommended jobs" className="mt-4 space-y-2">
          {answer.picks.map((pick, i) => (
            <PickCard key={pick.job.id} rank={i + 1} pick={pick} jobs={jobs} onOpen={onOpen} />
          ))}
        </ol>
      )}
      <GroundingNote grounding={run.grounding} />
      <p className="mt-1 text-xs text-muted-foreground">
        {usage.aiSteps} AI {usage.aiSteps === 1 ? "step" : "steps"}
        {usage.cacheHits > 0 ? ` (${usage.cacheHits} from cache)` : ""} · {formatMs(usage.ms)}
      </p>
    </m.section>
  );
}

function TurnView({ turn, onOpen, onRetry }: { turn: Turn; onOpen: (id: number) => void; onRetry: () => void }) {
  // Every job a tool returned in this run (answer links can only point at these).
  const jobs = new Map<number, AgentJob>();
  for (const step of turn.steps) for (const job of step.jobs) jobs.set(job.id, job);
  for (const pick of turn.run?.answer.picks ?? []) jobs.set(pick.job.id, pick.job);

  return (
    <article aria-label={`Question: ${turn.question}`} className="space-y-3">
      <div className="flex justify-end">
        <m.p
          initial={{ opacity: 0, x: 12 }}
          animate={{ opacity: 1, x: 0 }}
          transition={ENTER}
          className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-sm bg-primary px-4 py-2.5 text-sm text-primary-foreground"
        >
          {turn.question}
        </m.p>
      </div>
      <Card className="p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <Bot className="h-4 w-4 text-accent-foreground" aria-hidden="true" />
            How the agent worked it out
          </h2>
          {turn.run?.usage.simulated && <Badge variant="warning">Simulated AI</Badge>}
        </div>
        {turn.steps.length > 0 || turn.status === "running" ? (
          <ol aria-label="Steps" className="mt-4 space-y-5">
            {turn.steps.map((step) => (
              <StepItem key={step.index} step={step} onOpen={onOpen} />
            ))}
            {turn.status === "running" && (
              <li className="flex items-center gap-3 text-sm text-muted-foreground">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                </span>
                {turn.steps.length === 0 ? "Reading your question…" : "Choosing the next step…"}
              </li>
            )}
          </ol>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">The agent answered without calling a tool.</p>
        )}
        {turn.run && <AnswerView run={turn.run} jobs={jobs} onOpen={onOpen} />}
        {turn.status === "error" && turn.error && (
          <div className="mt-4">
            <ErrorState message={turn.error} onRetry={onRetry} />
          </div>
        )}
      </Card>
    </article>
  );
}

/** What a screen reader hears as the newest question moves along. */
function announcement(turn: Turn | undefined): string {
  if (!turn) return "";
  if (turn.status === "error") return `Ask JobPilot stopped: ${turn.error ?? "error"}`;
  if (turn.status === "done") return "Answer ready.";
  const last = turn.steps.at(-1);
  return last ? `Step ${last.index}: ${TOOL_META[last.tool].label}. ${last.error ?? last.summary}` : "Working on your question.";
}

/** Ask JobPilot: a question box, then each question's steps (live) and its grounded answer, newest first. */
export function AskView() {
  const { user } = useAuth();
  const uid = user?.uid;
  const [turns, setTurns] = useState<Turn[]>(() => loadTurns(uid));
  const [draft, setDraft] = useState("");
  const [openId, setOpenId] = useState<number | null>(null);
  const detail = useMatchDetail(openId);
  const abortRef = useRef<AbortController | null>(null);
  const running = turns.some((t) => t.status === "running");

  useEffect(() => saveTurns(uid, turns), [uid, turns]);
  // Leaving the page stops the run, so no more AI steps are spent on an answer nobody will see.
  useEffect(() => () => abortRef.current?.abort(), []);

  const update = (id: string, patch: (t: Turn) => Turn) =>
    setTurns((prev) => prev.map((t) => (t.id === id ? patch(t) : t)));

  const ask = async (text: string) => {
    const question = text.trim();
    if (question.length < QUESTION_MIN || running) return;
    const id = newTurnId();
    const turn: Turn = { id, question, status: "running", steps: [], run: null, error: null };
    setTurns((prev) => [turn, ...prev].slice(0, MAX_TURNS));
    setDraft("");
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      await askJobPilot(
        question,
        (event) => {
          if (event.type === "step") update(id, (t) => ({ ...t, steps: [...t.steps, event.step] }));
          else if (event.type === "done") update(id, (t) => ({ ...t, status: "done", run: event.run }));
          else update(id, (t) => ({ ...t, status: "error", error: event.message }));
        },
        controller.signal,
      );
    } catch (err) {
      if (controller.signal.aborted) return;
      const message =
        err instanceof ApiError ? err.message : "Could not reach JobPilot. Check your connection and try again.";
      update(id, (t) => ({ ...t, status: "error", error: message }));
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  };

  const stop = () => {
    abortRef.current?.abort();
    setTurns((prev) =>
      prev.map((t) => (t.status === "running" ? { ...t, status: "error", error: "You stopped this question." } : t)),
    );
  };

  const retry = (turn: Turn) => {
    setTurns((prev) => prev.filter((t) => t.id !== turn.id));
    void ask(turn.question);
  };

  const tooShort = draft.trim().length < QUESTION_MIN;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Ask JobPilot"
        description="Ask about your matches in plain words. The AI agent searches, compares and explains your real jobs with tools, shows every step it takes, and links every job it cites."
        actions={
          turns.length > 0 && !running ? (
            <Button variant="ghost" size="sm" onClick={() => setTurns([])}>
              <Eraser className="h-4 w-4" aria-hidden="true" />
              Clear
            </Button>
          ) : undefined
        }
      />

      <Card className="p-4 sm:p-5">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void ask(draft);
          }}
          className="space-y-3"
        >
          <label htmlFor="ask-question" className="text-sm font-medium">
            Your question
          </label>
          <Textarea
            id="ask-question"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void ask(draft);
              }
            }}
            rows={3}
            maxLength={QUESTION_MAX}
            placeholder="For example: remote Python jobs over $120k that I haven't applied to"
            aria-describedby="ask-hint"
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p id="ask-hint" className="text-xs text-muted-foreground">
              Enter to ask, Shift+Enter for a new line · up to 5 AI steps per question · {draft.length}/{QUESTION_MAX}
            </p>
            {running ? (
              <Button type="button" variant="outline" onClick={stop}>
                <CircleStop className="h-4 w-4" aria-hidden="true" />
                Stop
              </Button>
            ) : (
              <Button type="submit" disabled={tooShort}>
                <SendHorizontal className="h-4 w-4" aria-hidden="true" />
                Ask
              </Button>
            )}
          </div>
        </form>

        {turns.length === 0 && (
          <div className="mt-5 border-t border-border pt-4">
            <p className="text-sm font-medium">Try one of these</p>
            <ul className="mt-2 flex flex-col gap-2">
              {EXAMPLES.map((example) => (
                <li key={example}>
                  <button
                    type="button"
                    onClick={() => void ask(example)}
                    className="w-full rounded-lg border border-border px-3 py-2 text-left text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {example}
                  </button>
                </li>
              ))}
            </ul>
            <ul className="mt-4 grid gap-2 text-xs text-muted-foreground sm:grid-cols-3">
              <li className="flex items-start gap-1.5">
                <Search className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                It searches your own matches with real filters: skills, remote, salary, status.
              </li>
              <li className="flex items-start gap-1.5">
                <GitCompareArrows className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                It compares jobs against your resume using JobPilot&apos;s fit score.
              </li>
              <li className="flex items-start gap-1.5">
                <CheckCircle2 className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Every job it cites is checked against what its tools returned.
              </li>
            </ul>
          </div>
        )}
      </Card>

      <p className="sr-only" aria-live="polite">
        {announcement(turns[0])}
      </p>

      {turns.map((turn) => (
        <TurnView key={turn.id} turn={turn} onOpen={setOpenId} onRetry={() => retry(turn)} />
      ))}

      <JobDrawer
        open={openId !== null}
        match={detail.data ?? null}
        loading={detail.isPending}
        onClose={() => setOpenId(null)}
      />
    </div>
  );
}
