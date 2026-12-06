"use client";

import { ArrowLeft, Bookmark, CheckCircle2, MessagesSquare, RotateCcw, Sparkles, TriangleAlert } from "lucide-react";
import { m } from "motion/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { EmptyState, ErrorState, PageHeader } from "@/components/layout/page-parts";
import { CountUp, ENTER, FadeIn, staggerDelay } from "@/components/motion/primitives";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ApiError,
  useCreateInterviewPrep,
  useInterviewPrep,
  useMatchDetail,
  useScoreAnswer,
} from "@/lib/api-client";
import type { InterviewPrep, InterviewQuestion, InterviewTopic, InterviewTopicKind, InterviewTurn } from "@/lib/api-types";
import { INTERVIEW_ANSWER_MAX, INTERVIEW_ANSWER_MIN } from "@/lib/limits";
import { cn } from "@/lib/utils";

const KIND: Record<InterviewTopicKind, { label: string; variant: "warning" | "accent" | "success" | "outline" }> = {
  gap: { label: "Skill gap", variant: "warning" },
  requirement: { label: "From the posting", variant: "accent" },
  strength: { label: "Your strength", variant: "success" },
  role: { label: "The role", variant: "outline" },
};

const RUBRIC: { key: keyof InterviewTurn["scores"]; label: string }[] = [
  { key: "relevance", label: "Relevance" },
  { key: "specifics", label: "Specifics" },
  { key: "structure", label: "Structure" },
];

const errorText = (err: unknown, fallback: string) => (err instanceof ApiError ? err.message : fallback);

function TopicBadge({ topic }: { topic: InterviewTopic }) {
  const kind = KIND[topic.kind];
  return (
    <Badge variant={kind.variant} title={topic.quote ?? undefined}>
      {kind.label}: {topic.label}
    </Badge>
  );
}

function Bubble({ who, children }: { who: "interviewer" | "you"; children: React.ReactNode }) {
  const you = who === "you";
  return (
    <div className={cn("flex", you ? "justify-end" : "justify-start")}>
      {/* A chat bubble slides in from its own side when it appears. */}
      <m.div
        initial={{ opacity: 0, x: you ? 12 : -12 }}
        animate={{ opacity: 1, x: 0 }}
        transition={ENTER}
        className={cn("max-w-[90%] rounded-2xl px-4 py-2.5 text-sm", you ? "bg-accent text-accent-foreground" : "bg-muted")}
      >
        <p className="mb-0.5 text-xs font-semibold text-muted-foreground">{you ? "You" : "Interviewer"}</p>
        <div className="whitespace-pre-wrap break-words">{children}</div>
      </m.div>
    </div>
  );
}

function Dots({ value }: { value: number }) {
  return (
    <span className="flex gap-0.5" aria-hidden="true">
      {[1, 2, 3, 4, 5].map((i) => (
        <m.span
          key={i}
          initial={{ scale: 0.4, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ ...ENTER, delay: 0.15 + i * 0.05 }}
          className={cn("h-2 w-2 rounded-full", i <= value ? "bg-primary" : "bg-muted")}
        />
      ))}
    </span>
  );
}

function TurnScore({ turn }: { turn: InterviewTurn }) {
  return (
    <FadeIn delay={0.1} className="rounded-lg border border-border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold">
          Score: <CountUp value={turn.total} duration={0.6} className="tabular-nums" /> / 15
          <span className="sr-only">
            {" "}
            ({RUBRIC.map((r) => `${r.label} ${turn.scores[r.key]} of 5`).join(", ")})
          </span>
        </p>
        <ul className="flex flex-wrap gap-x-4 gap-y-1" aria-hidden="true">
          {RUBRIC.map((r) => (
            <li key={r.key} className="flex items-center gap-1.5 text-xs text-muted-foreground">
              {r.label} {turn.scores[r.key]}/5 <Dots value={turn.scores[r.key]} />
            </li>
          ))}
        </ul>
      </div>
      {turn.feedback.length > 0 && (
        <ul className="mt-3 space-y-2">
          {turn.feedback.map((f) => {
            const good = f.kind === "strength";
            const Icon = good ? CheckCircle2 : TriangleAlert;
            return (
              <li key={`${f.kind}-${f.quote}`} className="flex gap-2 text-sm">
                <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", good ? "text-success" : "text-warning")} aria-hidden="true" />
                <span>
                  <span className="font-medium">{good ? "Works well" : "To improve"}: </span>
                  <q className="italic text-muted-foreground">{f.quote}</q> {f.comment}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {turn.removed > 0 && (
        <p className="mt-2 text-xs text-muted-foreground">
          {turn.removed} AI {turn.removed === 1 ? "comment was" : "comments were"} removed because {turn.removed === 1 ? "its quote is" : "their quotes are"} not in your answer.
        </p>
      )}
    </FadeIn>
  );
}

function AnswerBox({
  id,
  label,
  initial,
  pending,
  error,
  onSubmit,
  onCancel,
}: {
  id: string;
  label: string;
  initial: string;
  pending: boolean;
  error: string | null;
  onSubmit: (answer: string) => void;
  onCancel?: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const length = draft.trim().length;
  const tooShort = length < INTERVIEW_ANSWER_MIN;
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!tooShort && !pending) onSubmit(draft.trim());
      }}
    >
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <Textarea
        id={id}
        value={draft}
        maxLength={INTERVIEW_ANSWER_MAX}
        rows={5}
        onChange={(e) => setDraft(e.target.value)}
        placeholder="Answer as you would in the interview. A real example works best: the situation, what you did, and the result."
        aria-describedby={`${id}-count`}
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span id={`${id}-count`} className="text-xs tabular-nums text-muted-foreground">
          {draft.length.toLocaleString("en-US")} / {INTERVIEW_ANSWER_MAX.toLocaleString("en-US")} characters
          {tooShort ? `, at least ${INTERVIEW_ANSWER_MIN}` : ""}
        </span>
        <div className="flex gap-2">
          {onCancel && (
            <Button type="button" variant="ghost" size="sm" onClick={onCancel} disabled={pending}>
              Cancel
            </Button>
          )}
          <Button type="submit" size="sm" disabled={tooShort || pending}>
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            {pending ? "Scoring…" : "Score my answer"}
          </Button>
        </div>
      </div>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </form>
  );
}

function QuestionCard({
  matchId,
  question,
  index,
  topic,
  turns,
}: {
  matchId: number;
  question: InterviewQuestion;
  index: number;
  topic: InterviewTopic | undefined;
  turns: InterviewTurn[];
}) {
  const score = useScoreAnswer(matchId);
  const [editing, setEditing] = useState(false);
  const [main, follow] = turns;
  const pendingTurn = score.isPending ? score.variables?.turn : null;
  const errorFor = (turn: 0 | 1) =>
    score.isError && score.variables?.turn === turn ? errorText(score.error, "Could not score your answer. Try again.") : null;
  const submit = (turn: 0 | 1) => (answer: string) =>
    score.mutate({ questionId: question.id, turn, answer }, { onSuccess: () => setEditing(false) });

  return (
    <m.li initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ ...ENTER, delay: staggerDelay(index, 0.06) }}>
      <Card className="space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold">Question {index + 1}</h3>
          {topic && <TopicBadge topic={topic} />}
        </div>
        <Bubble who="interviewer">{question.question}</Bubble>
        {(question.why || question.tip) && (
          <details className="text-sm text-muted-foreground">
            <summary className="cursor-pointer font-medium text-foreground">Why they ask and what to include</summary>
            {question.why && <p className="mt-2">{question.why}</p>}
            {question.tip && (
              <p className="mt-1">
                <span className="font-medium text-foreground">Tip: </span>
                {question.tip}
              </p>
            )}
          </details>
        )}

        {main && !editing ? (
          <>
            <Bubble who="you">{main.answer}</Bubble>
            <TurnScore turn={main} />
            <Button variant="ghost" size="sm" className="-ml-2" onClick={() => setEditing(true)} disabled={score.isPending}>
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Answer again
            </Button>
            {main.followUp && (
              <div className="space-y-3 border-l-2 border-border pl-3">
                <Bubble who="interviewer">{main.followUp}</Bubble>
                {follow ? (
                  <>
                    <Bubble who="you">{follow.answer}</Bubble>
                    <TurnScore turn={follow} />
                  </>
                ) : (
                  <AnswerBox
                    id={`answer-${question.id}-follow`}
                    label="Your answer to the follow-up"
                    initial=""
                    pending={pendingTurn === 1}
                    error={errorFor(1)}
                    onSubmit={submit(1)}
                  />
                )}
              </div>
            )}
          </>
        ) : (
          <AnswerBox
            id={`answer-${question.id}`}
            label="Your answer"
            initial={main?.answer ?? ""}
            pending={pendingTurn === 0}
            error={errorFor(0)}
            onSubmit={submit(0)}
            onCancel={main ? () => setEditing(false) : undefined}
          />
        )}
      </Card>
    </m.li>
  );
}

function Progress({ prep }: { prep: InterviewPrep }) {
  const scored = prep.questions.map((q) => prep.answers[q.id]?.[0]).filter((t): t is InterviewTurn => Boolean(t));
  const average = scored.length > 0 ? scored.reduce((sum, t) => sum + t.total, 0) / scored.length : null;
  return (
    <p className="text-sm">
      <strong>{scored.length}</strong> of {prep.questions.length} questions answered
      {average !== null ? `, average score ${average.toFixed(1)} / 15` : ""}.
    </p>
  );
}

/** Likely interview questions for one saved job (AI, tied to topics code listed) and a practice chat that scores answers. */
export function InterviewView({ matchId }: { matchId: number }) {
  const router = useRouter();
  const match = useMatchDetail(matchId);
  const saved = useInterviewPrep(matchId);
  const create = useCreateInterviewPrep(matchId);
  const [confirming, setConfirming] = useState(false);
  const job = match.data?.job;
  const goBack = () => (window.history.length > 1 ? router.back() : router.push("/app/saved"));

  const header = (
    <>
      <Button variant="ghost" size="sm" className="-ml-2 mb-2" onClick={goBack}>
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back
      </Button>
      <PageHeader
        title="Interview prep"
        description={
          job ? (
            <>
              For <strong className="font-medium text-foreground">{job.title}</strong> at {job.company}. Likely questions
              from the posting and your skill gaps, then practise your answers and get them scored.
            </>
          ) : (
            "Likely questions from the posting and your skill gaps, then practise your answers and get them scored."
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
  if (match.isPending || saved.isPending) {
    return (
      <div>
        {header}
        <Skeleton className="h-32 w-full" />
      </div>
    );
  }
  if (saved.isError) {
    return (
      <div>
        {header}
        <ErrorState message="Could not load your interview prep." onRetry={() => saved.refetch()} />
      </div>
    );
  }

  const prep = saved.data;
  const status = match.data.status;
  const createError = create.isError ? errorText(create.error, "Could not make the questions. Try again.") : null;

  if (!prep) {
    if (status !== "saved" && status !== "applied") {
      return (
        <div>
          {header}
          <EmptyState
            icon={Bookmark}
            title="Save this job first"
            description="Interview prep is for jobs you saved or applied to. Save it from Matches, then come back."
            action={
              <Link href="/app/matches" className="text-sm font-medium text-primary hover:underline">
                Go to Matches
              </Link>
            }
          />
        </div>
      );
    }
    return (
      <div>
        {header}
        <Card className="space-y-3 p-5">
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <MessagesSquare className="h-5 w-5 text-primary" aria-hidden="true" />
            Get your likely questions
          </h2>
          <p className="text-sm text-muted-foreground">
            JobPilot lists what an interviewer is likely to probe: skills this job asks for that your profile lacks, other
            must-haves in the posting, and your matching strengths. AI then writes up to 8 questions about them. This uses
            one AI request from your daily limit, and each answer you score uses one more.
          </p>
          <Button onClick={() => create.mutate()} disabled={create.isPending}>
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            {create.isPending ? "Writing questions…" : "Make my interview questions"}
          </Button>
          {createError && (
            <p role="alert" className="text-sm text-danger">
              {createError}
            </p>
          )}
        </Card>
      </div>
    );
  }

  const topics = new Map(prep.topics.map((t) => [t.id, t]));
  return (
    <div className="space-y-6">
      <div>
        {header}
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5" aria-label="Topics the questions cover">
            {prep.topics.map((t) => (
              <TopicBadge key={t.id} topic={t} />
            ))}
          </div>
          <Progress prep={prep} />
        </div>
      </div>

      <ol className="space-y-4" aria-label="Interview questions">
        {prep.questions.map((q, i) => (
          <QuestionCard
            key={`${prep.createdAt}-${q.id}`}
            matchId={matchId}
            question={q}
            index={i}
            topic={topics.get(q.topicId)}
            turns={prep.answers[q.id] ?? []}
          />
        ))}
      </ol>

      <div className="space-y-3 border-t border-border pt-4">
        <p className="text-xs text-muted-foreground">
          Questions and scores are written by AI{prep.simulated ? " (mock answers: development mode)" : ""}. The topics come
          from the posting and your profile; feedback that does not quote your answer is removed, and totals are added up
          by code{prep.removed > 0 ? `. ${prep.removed} AI ${prep.removed === 1 ? "question" : "questions"} that did not fit a topic were left out` : ""}.
        </p>
        {confirming ? (
          <div role="group" aria-label="Start over" className="flex flex-wrap items-center gap-2">
            <p className="text-sm">
              This clears your answers. The questions change only if the posting or your profile changed.
            </p>
            <Button
              size="sm"
              onClick={() => create.mutate(undefined, { onSettled: () => setConfirming(false) })}
              disabled={create.isPending}
            >
              {create.isPending ? "Starting over…" : "Clear my answers"}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirming(false)} disabled={create.isPending}>
              Keep these
            </Button>
          </div>
        ) : (
          <Button size="sm" variant="outline" onClick={() => setConfirming(true)}>
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            Start over
          </Button>
        )}
        {createError && (
          <p role="alert" className="text-sm text-danger">
            {createError}
          </p>
        )}
      </div>
    </div>
  );
}
