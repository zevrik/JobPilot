"use client";

import { ArrowRight, CheckCircle2, Circle } from "lucide-react";
import { m } from "motion/react";
import { useRouter } from "next/navigation";

import { PageHeader } from "@/components/layout/page-parts";
import { FadeIn } from "@/components/motion/primitives";
import { PreferencesEditor } from "@/components/preferences/preferences-editor";
import { ResumeSkills } from "@/components/preferences/resume-skills";
import { ResumeRankingPanel } from "@/components/resume/resume-ranking-panel";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { usePreferences, useProfile, useRefreshMatches } from "@/lib/api-client";

function Step({ done, children }: { done: boolean; children: React.ReactNode }) {
  const Icon = done ? CheckCircle2 : Circle;
  return (
    <li className="flex items-center gap-2 text-sm">
      {/* Keyed by state: when a step is done, its tick pops in. */}
      <m.span
        key={done ? "done" : "todo"}
        initial={{ scale: 0.5, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: "spring", stiffness: 500, damping: 28 }}
        className="inline-flex"
      >
        <Icon className={done ? "h-4 w-4 text-success" : "h-4 w-4 text-muted-foreground"} aria-hidden="true" />
      </m.span>
      <span className={done ? "text-foreground" : "text-muted-foreground"}>{children}</span>
      <span className="sr-only">{done ? "(done)" : "(to do)"}</span>
    </li>
  );
}

/** First-run flow: preferences → resume skills → rank jobs and go to Matches. */
export function OnboardingView() {
  const router = useRouter();
  const { toast } = useToast();
  const prefs = usePreferences();
  const profile = useProfile();
  const refresh = useRefreshMatches();

  const hasPrefs = (prefs.data?.version ?? 0) > 0;
  const hasSkills = (profile.data?.skills.length ?? 0) > 0;

  const finish = () =>
    refresh.mutate(undefined, {
      onSuccess: (r) => {
        toast({ kind: "success", title: `Ranked ${r.candidates.toLocaleString()} jobs: ${r.matched} matches` });
        router.push("/app/matches");
      },
    });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Set up your search"
        description="Tell JobPilot what you want and what you know. It ranks every open job against both."
      />

      <ol className="flex flex-wrap gap-x-6 gap-y-2" aria-label="Setup progress">
        <Step done={hasPrefs}>1. Describe your target role</Step>
        <Step done={hasSkills}>2. Add your skills from a resume (optional)</Step>
        <Step done={false}>3. Rank jobs</Step>
      </ol>

      <FadeIn>
        <section aria-labelledby="step-prefs" className="space-y-3">
          <h2 id="step-prefs" className="sr-only">
            Step 1: preferences
          </h2>
          <PreferencesEditor />
        </section>
      </FadeIn>

      <FadeIn delay={0.08}>
        <section aria-labelledby="step-resume" className="space-y-3">
          <h2 id="step-resume" className="sr-only">
            Step 2: resume skills
          </h2>
          <ResumeRankingPanel variant="onboarding" canRank={hasPrefs} onRank={() => {}} />
          <details className="rounded-xl border border-border bg-card">
            <summary className="cursor-pointer px-4 py-3 text-sm font-medium">No PDF? Paste your resume text or type skills instead</summary>
            <div className="border-t border-border">
              <ResumeSkills />
            </div>
          </details>
        </section>
      </FadeIn>

      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-4">
        <p className="mr-auto text-sm text-muted-foreground">
          {hasPrefs ? "Ready when you are. Ranking takes a few seconds." : "Save your filters first, then rank jobs."}
        </p>
        <Button onClick={finish} disabled={!hasPrefs || refresh.isPending}>
          {refresh.isPending ? "Ranking jobs…" : "Show my matches"}
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}
