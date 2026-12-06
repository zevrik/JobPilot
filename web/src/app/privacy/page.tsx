import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { SiteFooter, SiteHeader } from "@/components/layout/site-chrome";

export const metadata: Metadata = {
  title: "Privacy — JobPilot",
  description: "What JobPilot stores about you, who processes it, how long it is kept, and how to export or delete it.",
};

const UPDATED = "5 December 2026";

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="space-y-3">
      <h2 id={id} className="text-xl font-semibold tracking-tight">
        {title}
      </h2>
      <div className="space-y-3 text-[15px] leading-relaxed text-muted-foreground [&_strong]:text-foreground">{children}</div>
    </section>
  );
}

const STORED: { what: string; why: string; kept: string }[] = [
  { what: "Email address and name from your Google account", why: "Sign-in, and the weekly email if you turn it on", kept: "Until you delete your account" },
  { what: "What you are looking for (your text and the parsed filters)", why: "Ranking jobs for you", kept: "Until you change it or delete your account" },
  { what: "Your skills and up to 4 resumes (text only; the PDF file is not kept)", why: "Ranking and the resume score", kept: "Until you delete the resume or your account" },
  { what: "Your matches: scores (fit and meaning), AI summaries, saved / applied / dismissed, applied dates and your notes", why: "The Matches and Saved pages", kept: "Until you delete your account (untouched matches are replaced as jobs close)" },
  { what: "Tailored resume bullets for a job, with their fact-check results", why: "Showing a tailoring again without another AI request", kept: "Until you delete the resume, the match or your account" },
  { what: "Interview prep for a saved job: the questions, your practice answers and their scores", why: "Letting you come back to your practice without another AI request", kept: "Answers until you start over; the rest until you delete the match or your account" },
  { what: "Your decisions on suggested filter changes (applied, not for me, undone), with the job counts behind each", why: "Not suggesting the same change twice, and letting you undo it", kept: "Until you undo it or delete your account" },
  { what: "Weekly email setting and when it was last sent", why: "Sending it at most once a week", kept: "Until you delete your account" },
  { what: "AI usage log: which AI task ran, when, and whether it worked (not the text)", why: "Daily AI limits, reliability, and the totals on the public AI report card (never per person)", kept: "Kept; on account deletion it is no longer linked to you" },
];

const PROCESSORS: { name: string; role: string; data: string }[] = [
  { name: "Google Firebase Authentication", role: "Sign-in with Google", data: "Your Google account email, name and sign-in records" },
  { name: "Neon (PostgreSQL)", role: "Database", data: "Everything in the table above" },
  { name: "Vercel", role: "Hosting the website", data: "Requests to the site, including standard request logs" },
  { name: "Google Gemini API", role: "AI features", data: "The text you ask it to work on: your preferences text, resume text (skills, tips and the tailoring fact-check), resume bullet points with job details (tailoring), job details with your skills (match summaries), your Ask JobPilot questions with your skills, preferences and the details of matching jobs (Ask JobPilot), and, for suggested filter changes, your current filters with words, skills and companies that are common in the jobs you save or dismiss, with counts and short excerpts from those postings, for interview prep, the job title, company, the start of the posting and your skills (questions) and each practice answer with its question (scores), and, for the meaning score, your target roles, skills and the start of your preferences text" },
  { name: "Resend", role: "Sending the weekly email (only if you turn it on)", data: "Your email address and the email's content" },
  { name: "Sentry", role: "Error reports", data: "Error messages and stack traces only: no request bodies, headers, cookies or user details" },
];

/** Plain-language privacy page: what is stored, who processes it, how long it is kept, and your controls. */
export default function PrivacyPage() {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <SiteHeader />
      <main id="main" className="mx-auto w-full max-w-3xl flex-1 space-y-10 px-4 py-10 sm:px-6">
        <header className="space-y-2">
          <h1 className="text-3xl font-bold tracking-tight">Privacy</h1>
          <p className="text-muted-foreground">
            What JobPilot stores about you, who handles it, how long it is kept, and how to take it with you or delete it.
            Last updated {UPDATED}.
          </p>
        </header>

        <Section id="short" title="The short version">
          <ul className="list-disc space-y-1.5 pl-5">
            <li>JobPilot keeps only what it needs to rank jobs for you. It shows no ads and sells nothing.</li>
            <li>There is no analytics or tracking on the site, and it sets no cookies of its own.</li>
            <li>
              You can <strong>download all of your data</strong> or <strong>delete your account</strong> at any time from{" "}
              <Link href="/app/settings" className="font-medium text-primary hover:underline">
                Settings
              </Link>
              .
            </li>
            <li>The weekly email is off until you turn it on, and every email has a one-click unsubscribe link.</li>
          </ul>
        </Section>

        <Section id="stored" title="What is stored about you">
          {/* Focusable so keyboard users can scroll the table sideways on small screens. */}
          <div
            role="region"
            aria-label="What is stored, why and for how long"
            tabIndex={0}
            className="overflow-x-auto rounded-lg border border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <table className="w-full min-w-[36rem] text-left text-sm">
              <caption className="sr-only">Data JobPilot stores, why, and for how long</caption>
              <thead className="bg-muted text-foreground">
                <tr>
                  <th scope="col" className="px-3 py-2 font-semibold">What</th>
                  <th scope="col" className="px-3 py-2 font-semibold">Why</th>
                  <th scope="col" className="px-3 py-2 font-semibold">How long</th>
                </tr>
              </thead>
              <tbody>
                {STORED.map((r) => (
                  <tr key={r.what} className="border-t border-border align-top">
                    <td className="px-3 py-2 text-foreground">{r.what}</td>
                    <td className="px-3 py-2">{r.why}</td>
                    <td className="px-3 py-2">{r.kept}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            Job postings come from public company job boards (Greenhouse and Lever) and are not personal data about you.
          </p>
          <p>
            <strong>AI response cache.</strong> To save cost, AI answers are stored under a one-way fingerprint of the input,
            with no link to any account. A cached answer can contain details from what was sent (for example a list of
            skills, the search words and answer for an Ask JobPilot question, or the list of numbers that describes your profile for the meaning score). Ask JobPilot questions are not otherwise
            stored on the server. The cache has no automatic expiry yet.
          </p>
        </Section>

        <Section id="browser" title="What stays in your browser">
          <ul className="list-disc space-y-1.5 pl-5">
            <li>Your sign-in session (stored by Firebase in the browser&apos;s IndexedDB), until you sign out.</li>
            <li>
              Your theme, ranking options, the last role you scored a resume for, and how many jobs you had saved or dismissed
              when you last saw the suggestions banner (localStorage).
            </li>
            <li>
              Your last 10 Ask JobPilot questions and answers (sessionStorage), until you sign out, press Clear or close the
              tab.
            </li>
          </ul>
        </Section>

        <Section id="processors" title="Services that handle your data">
          <ul className="space-y-3">
            {PROCESSORS.map((p) => (
              <li key={p.name} className="rounded-lg border border-border p-3">
                <p className="font-medium text-foreground">
                  {p.name} <span className="font-normal text-muted-foreground">· {p.role}</span>
                </p>
                <p className="mt-1 text-sm">{p.data}</p>
              </li>
            ))}
          </ul>
          <p>
            Each service has its own privacy terms. The AI features use Google&apos;s Gemini API; under Google&apos;s terms for
            its free tier, Google may use content sent to it to improve its products. If you would rather not send your
            resume to an AI service, type your skills on the Profile page instead of uploading a resume.
          </p>
        </Section>

        <Section id="controls" title="Your controls">
          <ul className="list-disc space-y-1.5 pl-5">
            <li>
              <strong>Download my data</strong> (Settings): a JSON file with your account, preferences, profile, resumes,
              matches with notes, and AI usage counts.
            </li>
            <li>
              <strong>Delete account</strong> (Settings): removes your sign-in and everything in the table above straight
              away. Only the anonymous AI usage counts and the unlinked AI cache remain. Deleted data may stay in the
              database provider&apos;s short restore history before it is gone for good.
            </li>
            <li>
              <strong>Weekly email</strong>: turn it off in Settings, or use the unsubscribe link in any email.
            </li>
            <li>Edit or remove your preferences, skills, resumes and notes at any time.</li>
          </ul>
        </Section>

        <Section id="contact" title="Questions">
          <p>
            JobPilot is an open-source project. Ask a question or report a privacy problem by opening an issue on{" "}
            <a
              href="https://github.com/zevrik/JobPilot/issues"
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-primary hover:underline"
            >
              GitHub<span className="sr-only"> (opens in a new tab)</span>
            </a>
            . Please do not include personal details in a public issue.
          </p>
        </Section>
      </main>
      <SiteFooter />
    </div>
  );
}
