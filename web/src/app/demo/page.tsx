import { Eye, FilterX, Sparkles } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { primaryLink, SiteFooter, SiteHeader } from "@/components/layout/site-chrome";
import { DemoMatches } from "@/components/matches/demo-matches";
import { Card } from "@/components/ui/card";
import { loadDemoSnapshot } from "@/server/demo";

// Reads the database on every request; never prerendered at build time (CI has no DATABASE_URL).
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Live demo — JobPilot",
  description:
    "See JobPilot without signing in: real jobs ranked for a sample profile, with quality flags, AI match summaries, and filtered-out reasons.",
};

function Chips({ label, values }: { label: string; values: string[] }) {
  if (values.length === 0) return null;
  return (
    <div>
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <ul className="mt-1 flex flex-wrap gap-1.5">
        {values.map((v) => (
          <li key={v} className="rounded-md bg-accent px-2 py-0.5 text-xs font-medium text-accent-foreground">
            {v}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default async function DemoPage() {
  const demo = await loadDemoSnapshot(20);
  const filteredTotal = demo?.filteredByReason.reduce((a, r) => a + r.count, 0) ?? 0;

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <SiteHeader />
      <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-10">
        <div className="mb-6 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-accent/50 px-4 py-3 text-sm">
          <Eye className="h-4 w-4 text-primary" aria-hidden="true" />
          <span>
            Read-only demo. Matches and AI summaries were computed ahead of time for a sample profile, so this page makes
            no AI calls.
          </span>
        </div>

        <h1 className="text-3xl font-bold tracking-tight">Ranked matches for a sample profile</h1>
        <p className="mt-2 max-w-2xl text-muted-foreground">
          These are real, current postings from public company boards, scored against the profile on the left.
        </p>

        {!demo || demo.matches.length === 0 ? (
          <Card className="mt-8 p-8 text-center">
            <h2 className="text-base font-semibold">The demo is being prepared</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              No precomputed matches are stored yet. Sign in to rank jobs for your own profile.
            </p>
            <Link href="/app/onboarding" className={`${primaryLink} mt-5`}>
              Try it with your profile
            </Link>
          </Card>
        ) : (
          <div className="mt-8 grid gap-6 lg:grid-cols-[18rem_1fr]">
            <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start" aria-label="Sample profile">
              <Card className="space-y-4 p-5">
                <h2 className="text-sm font-semibold">Sample profile</h2>
                {demo.preferencesText && (
                  <blockquote className="border-l-2 border-primary pl-3 text-sm text-muted-foreground">
                    {demo.preferencesText}
                  </blockquote>
                )}
                {demo.preferences && (
                  <>
                    <Chips label="Target roles" values={demo.preferences.roles} />
                    <Chips label="Must-have skills" values={demo.preferences.must_have_skills} />
                    <Chips label="Nice to have" values={demo.preferences.nice_to_have_skills} />
                    <Chips label="Excluded industries" values={demo.preferences.excluded_industries} />
                  </>
                )}
                <Chips label="Resume skills" values={demo.skills} />
              </Card>

              {filteredTotal > 0 && (
                <Card className="p-5">
                  <h2 className="flex items-center gap-2 text-sm font-semibold">
                    <FilterX className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    Filtered out: {filteredTotal.toLocaleString()}
                  </h2>
                  <p className="mt-1 text-xs text-muted-foreground">Nothing is hidden silently. Every exclusion has a reason:</p>
                  <ul className="mt-3 space-y-1.5 text-sm">
                    {demo.filteredByReason.map((r) => (
                      <li key={r.reason} className="flex justify-between gap-2">
                        <span>{r.reason}</span>
                        <span className="tabular-nums text-muted-foreground">{r.count.toLocaleString()}</span>
                      </li>
                    ))}
                  </ul>
                </Card>
              )}

              <Card className="p-5">
                <p className="flex items-center gap-2 text-sm font-semibold">
                  <Sparkles className="h-4 w-4 text-primary" aria-hidden="true" />
                  Your turn
                </p>
                <p className="mt-1 text-sm text-muted-foreground">Describe the job you want and get your own ranking in under a minute.</p>
                <Link href="/app/onboarding" className={`${primaryLink} mt-4 w-full`}>
                  Get my matches
                </Link>
              </Card>
            </aside>

            <section aria-label="Top matches">
              <DemoMatches matches={demo.matches} preferences={demo.preferences} skills={demo.skills} />
            </section>
          </div>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
