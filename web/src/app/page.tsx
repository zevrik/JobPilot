import {
  ArrowRight,
  FilterX,
  GraduationCap,
  MessageSquareText,
  ShieldAlert,
  Sparkles,
  Target,
  type LucideIcon,
} from "lucide-react";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";

import { StatsStrip } from "@/components/landing/stats-strip";
import { Reveal } from "@/components/motion/primitives";
import { primaryLink, secondaryLink, SiteFooter, SiteHeader } from "@/components/layout/site-chrome";

export const metadata: Metadata = {
  title: "JobPilot — Job matching that shows its work",
  description:
    "JobPilot collects jobs from public company boards every day, removes duplicates, flags stale postings, and ranks every role against your skills with a clear reason for each score.",
};

const STEPS = [
  {
    icon: MessageSquareText,
    title: "Describe what you want",
    body: "Write a sentence or two about the role, skills, and deal-breakers. JobPilot turns it into filters you can edit.",
  },
  {
    icon: Target,
    title: "Get a ranked list",
    body: "Every open job gets a fit score from your skills, role, work mode, freshness, and posting quality.",
  },
  {
    icon: GraduationCap,
    title: "Apply with a plan",
    body: "Open any job to see why it fits and which skills to brush up on before you apply.",
  },
];

const FEATURES: { icon: LucideIcon; title: string; body: string }[] = [
  {
    icon: Sparkles,
    title: "Smart matching",
    body: "A transparent 100-point score with a per-part breakdown, plus a short AI summary for your top matches.",
  },
  {
    icon: ShieldAlert,
    title: "Ghost-post flags",
    body: "Stale, reposted, and vague listings are flagged with the stored reason, so you can skip them or look closer.",
  },
  {
    icon: FilterX,
    title: "Filtered-out transparency",
    body: "Jobs your rules exclude are listed by reason, never hidden. One click shows any of them anyway.",
  },
  {
    icon: GraduationCap,
    title: "Skill-gap hints",
    body: "Each explanation lists the missing skills by importance, with a concrete suggestion for each.",
  },
];

const FAQ = [
  {
    q: "Where do the jobs come from?",
    a: "From the public job boards that companies host themselves. A scheduled pipeline collects them daily, removes exact and near duplicates, and closes postings that disappear.",
  },
  {
    q: "How is the fit score calculated?",
    a: "With fixed rules, not AI: skill overlap (40 points), role match (20), work mode and location (15), freshness (10), and posting quality (15). The breakdown is shown on every job.",
  },
  {
    q: "What does the AI do?",
    a: "It turns your plain-language description into filters, extracts skills from your resume, and writes a short fit summary with skill gaps. Results are cached, and there is a daily usage cap.",
  },
  {
    q: "What happens to my resume text?",
    a: "It is stored with your account so your skills stay up to date, and only you can see it. It is never shown to employers.",
  },
  {
    q: "Is it free?",
    a: "Yes. Sign in with a Google account to rank jobs for your own profile, or open the live demo without signing in.",
  },
];

export default function HomePage() {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <SiteHeader />

      <main id="main" className="flex-1">
        {/* Scroll reveals start hidden; without JavaScript, show them. The hero is never animated (it is the first paint). */}
        <noscript>
          <style>{"[data-reveal]{opacity:1!important;transform:none!important}"}</style>
        </noscript>
        {/* Hero */}
        <section className="mx-auto grid max-w-6xl items-center gap-10 px-4 pb-12 pt-12 sm:px-6 sm:pt-20 lg:grid-cols-[1fr_1.1fr]">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1 text-xs font-medium text-muted-foreground">
              <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden="true" />
              Updated daily from public company boards
            </p>
            <h1 className="mt-5 text-4xl font-bold leading-tight tracking-tight sm:text-5xl">
              Job matching that shows its work.
            </h1>
            <p className="mt-4 max-w-xl text-lg text-muted-foreground">
              JobPilot ranks real, current openings against your skills, flags ghost posts, and tells you exactly why each
              job made the list, or why it did not.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/app/onboarding" className={primaryLink}>
                Get my matches
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link href="/demo" className={secondaryLink}>
                See the live demo
              </Link>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
            <Image
              src="/product-matches.png"
              alt="JobPilot ranked matches: job cards with fit scores, matched-skill chips, Good quality badges, and AI fit summaries. Company names are replaced with neutral labels."
              width={1188}
              height={891}
              priority
              sizes="(min-width: 1024px) 600px, 100vw"
              className="h-auto w-full dark:hidden"
            />
            <Image
              src="/product-matches-dark.png"
              alt="JobPilot ranked matches in dark mode: job cards with fit scores, matched-skill chips, Good quality badges, and AI fit summaries. Company names are replaced with neutral labels."
              width={1188}
              height={891}
              sizes="(min-width: 1024px) 600px, 100vw"
              className="hidden h-auto w-full dark:block"
            />
          </div>
        </section>

        {/* Live stats */}
        <section aria-labelledby="stats-h" className="border-y border-border bg-card">
          <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
            <h2 id="stats-h" className="sr-only">
              Live pipeline numbers
            </h2>
            <StatsStrip />
          </div>
        </section>

        {/* How it works */}
        <section aria-labelledby="how-h" className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
          <h2 id="how-h" className="text-2xl font-semibold tracking-tight sm:text-3xl">
            How it works
          </h2>
          <ol className="mt-8 grid gap-4 md:grid-cols-3">
            {STEPS.map(({ icon: Icon, title, body }, i) => (
              <Reveal as="li" key={title} delay={i * 0.08} className="rounded-xl border border-border bg-card p-6 shadow-card">
                <div className="flex items-center gap-3">
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent text-accent-foreground">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span className="text-sm font-medium text-muted-foreground">Step {i + 1}</span>
                </div>
                <h3 className="mt-4 font-semibold">{title}</h3>
                <p className="mt-2 text-sm text-muted-foreground">{body}</p>
              </Reveal>
            ))}
          </ol>
        </section>

        {/* Features */}
        <section aria-labelledby="features-h" className="border-t border-border bg-muted/40">
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
            <h2 id="features-h" className="text-2xl font-semibold tracking-tight sm:text-3xl">
              Less noise, more signal
            </h2>
            <ul className="mt-8 grid gap-4 sm:grid-cols-2">
              {FEATURES.map(({ icon: Icon, title, body }, i) => (
                <Reveal
                  as="li"
                  key={title}
                  delay={(i % 2) * 0.08}
                  className="flex gap-4 rounded-xl border border-border bg-card p-6 transition-shadow hover:shadow-card"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div>
                    <h3 className="font-semibold">{title}</h3>
                    <p className="mt-1 text-sm text-muted-foreground">{body}</p>
                  </div>
                </Reveal>
              ))}
            </ul>
          </div>
        </section>

        {/* FAQ */}
        <section aria-labelledby="faq-h" className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
          <h2 id="faq-h" className="text-2xl font-semibold tracking-tight sm:text-3xl">
            Questions
          </h2>
          <div className="mt-6 divide-y divide-border rounded-xl border border-border bg-card">
            {FAQ.map(({ q, a }) => (
              <details key={q} className="group px-5 py-4">
                <summary className="cursor-pointer list-none rounded font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                  <span className="flex items-center justify-between gap-4">
                    {q}
                    <span className="text-muted-foreground transition-transform group-open:rotate-45" aria-hidden="true">
                      +
                    </span>
                  </span>
                </summary>
                <p className="mt-3 text-sm text-muted-foreground">{a}</p>
              </details>
            ))}
          </div>

          <Reveal className="mt-12 rounded-xl border border-border bg-card p-8 text-center shadow-card">
            <h2 className="text-xl font-semibold">Ready to see your matches?</h2>
            <p className="mt-2 text-sm text-muted-foreground">It takes about a minute from sign-in to a ranked list.</p>
            <div className="mt-5 flex flex-wrap justify-center gap-3">
              <Link href="/app/onboarding" className={primaryLink}>
                Get started
              </Link>
              <Link href="/demo" className={secondaryLink}>
                Try the demo
              </Link>
            </div>
          </Reveal>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
