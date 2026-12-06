"use client";

import { GraduationCap, Route, Sparkles } from "lucide-react";
import Link from "next/link";
import { AnimatePresence, m } from "motion/react";
import { useState } from "react";

import { CardListSkeleton, EmptyState, ErrorState, PageHeader } from "@/components/layout/page-parts";
import { FadeIn, GrowBar, listItemMotion, staggerDelay } from "@/components/motion/primitives";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useRoadmap, useRoadmapPlan } from "@/lib/api-client";
import type { RoadmapPlanData, RoadmapSkill, RoadmapThreshold } from "@/lib/api-types";
import { cn } from "@/lib/utils";

const THRESHOLDS: RoadmapThreshold[] = [60, 70, 80];
const SHOWN = 8;
const int = (n: number) => new Intl.NumberFormat("en-US").format(n);
const jobs = (n: number) => `${int(n)} ${n === 1 ? "job" : "jobs"}`;

const net = (s: RoadmapSkill, t: RoadmapThreshold) => s.impact[t].up - s.impact[t].down;
const signed = (n: number) => (n > 0 ? `+${int(n)}` : n < 0 ? `-${int(-n)}` : "0");

/** Skills that lift any job at a line, best net gain first: the same list the server picks the plan's skills from. */
function ranked(skills: RoadmapSkill[], t: RoadmapThreshold): RoadmapSkill[] {
  return skills
    .filter((s) => s.impact[t].up > 0)
    .sort(
      (a, b) =>
        net(b, t) - net(a, t) ||
        b.impact[t].up - a.impact[t].up ||
        b.jobsAsking - a.jobsAsking ||
        a.skill.localeCompare(b.skill),
    );
}

function ThresholdPicker({ value, onChange }: { value: RoadmapThreshold; onChange: (t: RoadmapThreshold) => void }) {
  return (
    <div role="group" aria-label="Fit-score line" className="flex flex-wrap items-center gap-2">
      <span className="text-sm text-muted-foreground">Count jobs reaching a fit score of</span>
      {THRESHOLDS.map((t) => (
        <button
          key={t}
          type="button"
          aria-pressed={value === t}
          onClick={() => onChange(t)}
          className={cn(
            "inline-flex h-10 min-w-12 items-center justify-center rounded-lg border px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            value === t
              ? "border-primary bg-accent text-accent-foreground"
              : "border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground",
          )}
        >
          {t}
        </button>
      ))}
    </div>
  );
}

function SkillRow({ skill, rank, t, best }: { skill: RoadmapSkill; rank: number; t: RoadmapThreshold; best: number }) {
  const { up, down } = skill.impact[t];
  return (
    <m.li {...listItemMotion(rank - 1)}>
      <Card className="p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h3 className="text-base font-semibold">
            <span className="mr-2 text-sm font-medium text-muted-foreground">#{rank}</span>
            {skill.skill}
          </h3>
          <p className="text-sm font-semibold text-success">
            +{jobs(up)} would reach {t}
          </p>
        </div>
        <div className="mt-2 h-1.5 rounded-full bg-muted" aria-hidden="true">
          {/* Keyed by the line, so the bar grows again when the line changes. */}
          <GrowBar key={t} pct={Math.max(4, (up / best) * 100)} delay={0.1} className="h-1.5 rounded-full bg-primary" />
        </div>
        <p className="mt-2 text-sm text-muted-foreground">
          {down > 0
            ? `${jobs(down)} that do not list it would drop below ${t}, so the net change is ${signed(net(skill, t))}.`
            : `None would drop below ${t}.`}{" "}
          Listed by {jobs(skill.jobsAsking)} you were matched with.
        </p>
      </Card>
    </m.li>
  );
}

function Plan({ plan }: { plan: RoadmapPlanData }) {
  if (plan.notice) {
    return (
      <Card role="status" className="p-4 text-sm">
        {plan.notice}
      </Card>
    );
  }
  if (plan.plans.length === 0) {
    return <p className="text-sm text-muted-foreground">No skill would add jobs at this line, so there is nothing to plan.</p>;
  }
  return (
    <div className="space-y-3">
      {plan.plans.map((p, i) => (
        <FadeIn key={p.skill} delay={staggerDelay(i, 0.08)}>
          <Card className="p-4">
            <h3 className="text-base font-semibold">{p.skill}</h3>
            <p className="mt-0.5 text-xs font-medium text-muted-foreground">
              From the ranking code: +{jobs(p.up)} would reach {plan.threshold}
              {p.down > 0 ? `, ${int(p.down)} would drop below, net ${signed(p.up - p.down)}` : ""}.
            </p>
            {p.why && <p className="mt-2 text-sm">{p.why}</p>}
            <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm">
              {p.steps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
            {p.project && (
              <p className="mt-3 text-sm">
                <span className="font-medium">Project: </span>
                {p.project}
              </p>
            )}
          </Card>
        </FadeIn>
      ))}
      <p className="text-xs text-muted-foreground">
        Plan written by AI{plan.simulated ? " (mock answer: development mode)" : ""}. The job counts come from the ranking
        code, not from the AI
        {plan.removed > 0 ? `; ${plan.removed} AI ${plan.removed === 1 ? "line" : "lines"} that stated job counts were removed` : ""}.
      </p>
    </div>
  );
}

/** Skills that would lift the most of your jobs over a fit-score line (code), and a learning plan for the top ones (AI). */
export function RoadmapView() {
  const roadmap = useRoadmap();
  const makePlan = useRoadmapPlan();
  const [threshold, setThreshold] = useState<RoadmapThreshold>(70);

  const header = (
    <PageHeader
      title="Skill roadmap"
      description="Which skills would lift the most of your jobs over a fit-score line. The counts come from the same ranking code as Matches; the learning plan comes from AI."
    />
  );

  if (roadmap.isPending) {
    return (
      <div>
        {header}
        <CardListSkeleton count={3} />
      </div>
    );
  }
  if (roadmap.isError) {
    return (
      <div>
        {header}
        <ErrorState message="Could not load your skill roadmap." onRetry={() => roadmap.refetch()} />
      </div>
    );
  }

  const data = roadmap.data;
  if (!data.hasProfile) {
    return (
      <div>
        {header}
        <EmptyState
          icon={Route}
          title="Add your skills or target roles first"
          description="The roadmap compares jobs with your profile. Add skills or describe the roles you want, then come back."
          action={
            <Link href="/app/profile" className="text-sm font-medium text-primary underline underline-offset-2">
              Go to Profile
            </Link>
          }
        />
      </div>
    );
  }

  const list = ranked(data.skills, threshold);
  const shown = list.slice(0, SHOWN);
  const best = Math.max(1, ...shown.map((s) => s.impact[threshold].up));
  const noNetGain = shown.length > 0 && net(shown[0], threshold) <= 0;
  const skillCount = data.userSkillCount;
  const plan = makePlan.data && makePlan.data.threshold === threshold ? makePlan.data : null;

  return (
    <div className="space-y-8">
      <div>
        {header}
        <div className="space-y-3">
          <ThresholdPicker value={threshold} onChange={setThreshold} />
          <p className="text-sm">
            Right now <strong>{jobs(data.aboveNow[threshold])}</strong> of the {int(data.jobsConsidered)} you are matched
            with score {threshold} or more.
          </p>
        </div>
      </div>

      <section aria-labelledby="roadmap-skills-h" className="space-y-3">
        <h2 id="roadmap-skills-h" className="text-lg font-semibold">
          Skills that would lift the most jobs
        </h2>
        {shown.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No single skill from the 42-skill list would lift a job to {threshold}. Try another line.
          </p>
        ) : (
          <>
            {noNetGain && (
              <p role="note" className="rounded-lg border border-border bg-muted/50 p-3 text-sm">
                At {threshold}, each skill lowers at least as many jobs as it lifts. The skill part of the fit score is the
                share of your {skillCount} skills a job lists, so with this many a new skill mostly helps the jobs that ask
                for it. The skills below still lift the most jobs that list them.
              </p>
            )}
          {/* Changing the line reorders the rows: they slide to their new rank, and dropped skills fade out. */}
          <ol className="relative space-y-3">
            <AnimatePresence initial>
              {shown.map((s, i) => (
                <SkillRow key={s.skill} skill={s} rank={i + 1} t={threshold} best={best} />
              ))}
            </AnimatePresence>
          </ol>
          </>
        )}
        <details className="text-sm text-muted-foreground">
          <summary className="cursor-pointer font-medium text-foreground">How this is counted</summary>
          <p className="mt-2 leading-relaxed">
            Each skill is added to your profile one at a time, and every job you are matched with is scored again with the
            same code as Matches (jobs your filters hide and jobs you dismissed are left out). The skill part of the fit
            score is the share of your skills a job lists, so a new skill also lowers jobs that do not list it a little;
            those are counted too. If you add the skill and refresh, Matches shows these numbers. Only skills from the
            42-skill list can be counted.
          </p>
        </details>
      </section>

      <section aria-labelledby="roadmap-plan-h" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="roadmap-plan-h" className="flex items-center gap-2 text-lg font-semibold">
            <GraduationCap className="h-5 w-5 text-primary" aria-hidden="true" />
            Learning plan
          </h2>
          <Button onClick={() => makePlan.mutate(threshold)} disabled={makePlan.isPending || shown.length === 0}>
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            {makePlan.isPending ? "Writing your plan…" : plan ? "Make it again" : "Make my learning plan"}
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">
          For the top {Math.min(3, shown.length)} skills at {threshold}. Uses one AI request from your daily limit; the same
          plan again comes from the cache.
        </p>
        {plan && <Plan plan={plan} />}
      </section>
    </div>
  );
}
