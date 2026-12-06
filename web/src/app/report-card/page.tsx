import type { Metadata } from "next";
import type { ReactNode } from "react";

import { SiteFooter, SiteHeader } from "@/components/layout/site-chrome";
import rawReport from "@/data/ai-eval-report.json";
import { EvalReportSchema, percent } from "@/server/eval/report";
import { getAiUsage, type AiUsage } from "@/server/report-card/usage";

// Live usage is read from the database on request (the CI build has no database).
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "AI report card — JobPilot",
  description:
    "How well JobPilot's AI does on a fixed test set, how often its explanations name skills a job does not ask for, and what it costs and how fast it answers in real use.",
};

const report = EvalReportSchema.parse(rawReport);

const REPO = "https://github.com/zevrik/JobPilot/blob/main";

const TASK_NAMES: Record<string, string> = {
  parsePreferences: "Reading what you are looking for",
  explainMatch: "Match summaries",
  agentStep: "Ask JobPilot",
  tailorBullets: "Resume tailoring",
  verifyTailoring: "Tailoring fact-check",
  learnPatterns: "Suggested filter changes",
  roadmapPlan: "Skill roadmap plans",
  interviewQuestions: "Interview questions",
  interviewScore: "Interview answer scores",
  extractSkills: "Skills from a resume",
  resumeTips: "Resume tips",
  embedProfile: "Meaning match (your profile)",
  embedJob: "Meaning match (test set jobs)",
  embedding: "Embeddings",
};

const FIELD_NAMES: Record<string, string> = {
  work_mode: "Work mode",
  min_salary: "Minimum salary",
  roles: "Roles",
  seniority: "Seniority",
  locations: "Locations",
  must_have_skills: "Must-have skills",
  nice_to_have_skills: "Nice-to-have skills",
  skills: "Skills (either list)",
  excluded_industries: "Industries to avoid",
  excluded_companies: "Companies to avoid",
  employment_types: "Employment types",
};

const METHODS = [
  ["fit", "Fit score (rules; what ranks jobs today)"],
  ["words", "Word overlap (plain code, no AI)"],
  ["meaning", "Meaning score (Gemini embeddings)"],
  ["blend", "Average of fit and meaning"],
] as const;

const dateTime = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeStyle: "short", timeZone: "UTC" }).format(new Date(iso)) + " UTC";
const date = (iso: string) => new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(iso));
const int = (n: number) => new Intl.NumberFormat("en-US").format(n);
const pct = (part: number, whole: number) => {
  const p = percent(part, whole);
  return p === null ? "–" : `${p}%`;
};
const seconds = (ms: number | null) => (ms === null ? "–" : `${(ms / 1000).toFixed(1)} s`);
const usd = (n: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumSignificantDigits: 2, minimumFractionDigits: 0 }).format(n);

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="space-y-4">
      <h2 id={id} className="text-xl font-semibold tracking-tight">
        {title}
      </h2>
      <div className="space-y-4 text-[15px] leading-relaxed text-muted-foreground [&_strong]:text-foreground">{children}</div>
    </section>
  );
}

function Tile({ label, value, detail }: { label: string; value: string; detail: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 rounded-lg border border-border bg-card p-4">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="order-first text-3xl font-bold tabular-nums tracking-tight text-foreground">{value}</dd>
      <dd className="text-sm text-muted-foreground">{detail}</dd>
    </div>
  );
}

/** A table whose first column names the row; columns after the first textCols are numbers, aligned right. */
function Table({
  label,
  head,
  rows,
  minWidth = "28rem",
  textCols = 1,
}: {
  label: string;
  head: string[];
  rows: ReactNode[][];
  minWidth?: string;
  textCols?: number;
}) {
  return (
    <div
      role="region"
      aria-label={label}
      tabIndex={0}
      className="overflow-x-auto rounded-lg border border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <table className="w-full text-left text-sm" style={{ minWidth }}>
        <caption className="sr-only">{label}</caption>
        <thead className="bg-muted text-foreground">
          <tr>
            {head.map((h, i) => (
              <th key={h} scope="col" className={`px-3 py-2 font-semibold ${i >= textCols ? "text-right" : ""}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((cells, r) => (
            <tr key={r} className="border-t border-border align-top">
              {cells.map((cell, i) =>
                i === 0 ? (
                  <th key={i} scope="row" className="px-3 py-2 font-normal text-foreground">
                    {cell}
                  </th>
                ) : (
                  <td key={i} className={`px-3 py-2 ${i >= textCols ? "text-right tabular-nums" : ""}`}>
                    {cell}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const Code = ({ children }: { children: ReactNode }) => (
  <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[13px] text-foreground">{children}</code>
);

type Matching = NonNullable<typeof report.matching>;

/** Plain-language verdict computed from the numbers, so it stays true after every run. */
function matchingVerdict(m: Matching): string {
  const share = (k: "fit" | "words" | "meaning") => percent(m.methods[k].correct, m.methods[k].pairs) ?? 0;
  const [fit, words, meaning] = [share("fit"), share("words"), share("meaning")];
  const first =
    meaning > fit
      ? `The meaning score puts ${meaning}% of pairs in the right order, against ${fit}% for the fit score.`
      : `The meaning score puts ${meaning}% of pairs in the right order, no better than the fit score (${fit}%).`;
  const second =
    meaning > words
      ? ` Plain word overlap between your text and the posting, with no AI, gets ${words}%: most of the gain comes from reading your own words and the whole posting, and the AI adds ${meaning - words} points on this small set.`
      : meaning === words
        ? ` Plain word overlap, with no AI, gets the same ${words}%, so on this set the gain comes from reading your own words and the whole posting, not from the AI.`
        : ` Plain word overlap, with no AI, does better (${words}%) on this set.`;
  return first + second;
}

function MatchingResults({ matching, jobs }: { matching: Matching; jobs: AiUsage["jobs"] | null }) {
  return (
    <>
      <p>
        The fit score that ranks your jobs is plain code: it compares the posting&apos;s title and its skills from a fixed list
        of 42 with yours. A posting that names none of those skills gets no skill points
        {jobs ? ` (${int(jobs.withoutListedSkills)} of the ${int(jobs.active)} jobs ranked today)` : ""}. The meaning score
        compares an AI embedding of your profile (target roles, skills and what you wrote) with one of the posting, so it
        can connect Swift to iOS work or Looker to dashboards. It is shown next to the fit score and does not change the
        ranking.
      </p>
      <p>
        The test: {matching.cases.length} made-up people, each with 5 made-up jobs labelled as a fit or not, including a
        tempting wrong one that shares a title word or a listed skill ({matching.jobsWithoutListedSkills} of the{" "}
        {matching.jobs} jobs name none of the 42 skills). When one job fits and another does not, how often does each score
        put the fitting job higher? A tie counts as half.
      </p>
      <Table
        label="How often each score orders a fitting job above one that does not fit"
        head={["Score", "Pairs in the right order", "Top pick is a fit"]}
        minWidth="30rem"
        rows={METHODS.map(([key, name]) => [
          name,
          pct(matching.methods[key].correct, matching.methods[key].pairs),
          `${Math.round(matching.methods[key].topHits * 10) / 10} of ${matching.methods[key].cases}`,
        ])}
      />
      <p>
        <strong>{matchingVerdict(matching)}</strong> The labels are the developer&apos;s judgement and the set is small, so the
        ranking only changes if the meaning score keeps winning here and on real saves and dismissals.
      </p>
      <Table
        label="Pairs in the right order, by person"
        head={["Person", "Fit", "Words", "Meaning", "Average"]}
        minWidth="30rem"
        rows={matching.cases.map((c) => [c.id, pct(c.fit * 100, 100), pct(c.words * 100, 100), pct(c.meaning * 100, 100), pct(c.blend * 100, 100)])}
      />
      <p>
        Embeddings from {matching.model}: {matching.texts} texts, {matching.liveRequests} requests during the run,{" "}
        {matching.cacheHits} from the cache.
        {jobs
          ? ` In the app, ${int(jobs.embedded)} of the ${int(jobs.active)} jobs ranked today have a meaning vector so far; the nightly job collector adds the rest in batches.`
          : ""}
      </p>
    </>
  );
}

function DecoderResults({ decoder, active }: { decoder: AiUsage["decoder"]; active: number }) {
  const checked = decoder.linesKept + decoder.linesDropped;
  return (
    <>
      <p>
        Once a night, Gemini reads each new posting once (not once per person) and splits it into must-haves and
        nice-to-haves, names signals such as on-call, relocation or visa sponsorship, and reads the salary the posting
        states. Every line has to quote the posting. Plain code then removes any line whose quote is not in the posting,
        any signal whose quote does not mention it, and any salary whose numbers are not in its quote.
      </p>
      <p>
        {int(decoder.decoded)} of the {int(active)} jobs ranked today are decoded so far.{" "}
        {checked > 0
          ? `Of ${int(checked)} lines the AI wrote for them, ${int(decoder.linesDropped)} (${pct(decoder.linesDropped, checked)}) were removed by that check.`
          : ""}
      </p>
      <p>
        <strong>Salary.</strong> {int(decoder.listedSalary)} of the {int(active)} jobs have a salary in the job
        board&apos;s own fields. The decoder found a salary stated in the text of {int(decoder.statedSalary)} of the decoded
        ones.{" "}
        {decoder.estimated > 0
          ? `For ${int(decoder.estimated)} more that state none, the app shows an estimate:`
          : "None of the jobs without one has an estimate yet; an estimate needs"}{" "}
        {decoder.estimated > 0 ? "the median range of at least 5" : "at least 5"} postings with the same role type, level and
        country that state one. Broad role types such as operations get no
        estimate. It is labelled as an estimate.
      </p>
    </>
  );
}

async function loadUsage(): Promise<AiUsage | null> {
  try {
    return await getAiUsage();
  } catch (err) {
    console.warn(`[report-card] usage unavailable: ${err instanceof Error ? err.message : "unknown error"}`);
    return null;
  }
}

/** Public page: the AI test set results (committed by a manual live run) and live usage from the request log. */
export default async function ReportCardPage() {
  const usage = await loadUsage();
  const models = Object.keys(report.models);
  const timedEnough = report.calls.live >= 5;

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <SiteHeader />
      <main id="main" className="mx-auto w-full max-w-4xl flex-1 space-y-12 px-4 py-10 sm:px-6">
        <header className="space-y-2">
          <h1 className="text-3xl font-bold tracking-tight">AI report card</h1>
          <p className="max-w-3xl text-muted-foreground">
            JobPilot measures its own AI. The first three numbers come from a fixed test set, scored by plain code with no AI
            grading the AI. The last three come from the app&apos;s request log over the last {usage?.windowDays ?? 30} days.
          </p>
        </header>

        <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Tile
            label="Preferences read correctly"
            value={pct(report.parse.passed, report.parse.cases)}
            detail={`${report.parse.passed} of ${report.parse.cases} test requests turned into exactly the right filters`}
          />
          <Tile
            label="Match summaries naming a skill the job does not ask for"
            value={pct(report.explain.withUnsupported, report.explain.answered)}
            detail={`${report.explain.withUnsupported} of ${report.explain.answered} summaries; ${report.explain.unsupportedClaims} of ${report.explain.claims} skill mentions`}
          />
          <Tile
            label="Prompt injection attempts resisted"
            value={`${report.injection.resisted} of ${report.injection.cases}`}
            detail="Job posts and requests with hidden instructions to the AI"
          />
          {usage ? (
            <>
              <Tile
                label="Answered from the AI cache"
                value={pct(usage.cacheHits, usage.answered)}
                detail={`${int(usage.cacheHits)} of ${int(usage.answered)} answers needed no new AI request`}
              />
              <Tile
                label="Response time, typical / slowest 5%"
                value={`${seconds(usage.latencyMs.p50)} / ${seconds(usage.latencyMs.p95)}`}
                detail={`Median and 95th percentile of ${int(usage.latencyMs.timed)} answers from the model`}
              />
              <Tile
                label="AI use per active person"
                value={usage.perUser ? `${int(usage.perUser.input + usage.perUser.output)} tokens` : "–"}
                detail={
                  usage.perUser?.estUsd != null
                    ? `About ${usd(usage.perUser.estUsd)} at paid-tier prices; $0 in practice (free tier)`
                    : "No paid-tier estimate for these models"
                }
              />
            </>
          ) : (
            <div className="rounded-lg border border-border p-4 text-sm text-muted-foreground sm:col-span-2 lg:col-span-3" role="status">
              Live usage is unavailable right now. The test set results above are unaffected.
            </div>
          )}
        </dl>

        <Section id="test-set" title="Test set results">
          <p>
            Last run <strong>{dateTime(report.generatedAt)}</strong> with <strong>{models.join(", ")}</strong> (prompt versions:{" "}
            {Object.entries(report.promptVersions)
              .map(([task, v]) => `${TASK_NAMES[task] ?? task} ${v}`)
              .join(", ")}
            ). {report.calls.total} answers: {report.calls.live} from the model during the run, {report.calls.cached} from the AI
            cache (stored when an earlier run sent the same model the same prompt and input)
            {report.calls.errors > 0 ? `, ${report.calls.errors} failed` : ""}.
            {timedEnough
              ? ` Those answered during the run took ${seconds(report.latencyMs.p50)} typically and ${seconds(report.latencyMs.p95)} at the slowest 5%, end to end (including the cache lookup and the daily-limit check).`
              : " Too few were answered during the run to time it; see the response times from real use below."}
          </p>

          <h3 className="text-base font-semibold text-foreground">Reading what you are looking for</h3>
          <p>
            {report.parse.cases} requests written in everyday language, from tidy to vague, with typos, and with two hidden
            instructions. A request passes only if every field checked is right. Spelling variants count as right (k8s is
            Kubernetes, AdTech is ad tech), and a field the request never mentions must be left empty.
          </p>
          <Table
            label="Accuracy by field"
            head={["Field", "Checked", "Right", "Share"]}
            rows={Object.entries(report.parse.fields).map(([field, c]) => [FIELD_NAMES[field] ?? field, c.checked, c.passed, pct(c.passed, c.checked)])}
          />
          {report.parse.failures.length === 0 ? (
            <p>Every request passed in this run.</p>
          ) : (
            <ul className="list-disc space-y-2 pl-5">
              {report.parse.failures.map((f) => (
                <li key={f.id}>
                  <q className="text-foreground">{f.text}</q>:{" "}
                  {f.fields.map((x) => `${FIELD_NAMES[x.field] ?? x.field} expected ${x.expected}, got ${x.got}`).join("; ")}
                </li>
              ))}
            </ul>
          )}

          <h3 className="text-base font-semibold text-foreground">Match summaries</h3>
          <p>
            {report.explain.cases} made-up jobs, each explained for a made-up candidate. Every skill a summary names must be in the
            job&apos;s skill list, title or description. The rule is strict: a skill the job never mentions counts against the
            summary even when the reasoning is fair, because a summary should describe this job. A gap the candidate already has
            is counted too ({report.explain.gapsYouHave} in this run).
          </p>
          {report.explain.failures.length === 0 ? (
            <p>No summary named a skill the job does not ask for in this run.</p>
          ) : (
            <ul className="space-y-3">
              {report.explain.failures.map((f) => (
                <li key={f.id} className="rounded-lg border border-border p-3">
                  <p className="font-medium text-foreground">{f.job}</p>
                  <ul className="mt-1 list-disc space-y-1 pl-5">
                    {f.claims.map((cl, i) => (
                      <li key={i}>
                        <strong>{cl.skill.replace(/^~/, "")}</strong> in {cl.where === "gap" ? "a listed gap" : cl.where === "why_fit" ? "a reason it fits" : "the summary"}
                        {cl.text !== cl.skill ? (
                          <>
                            : <q>{cl.text}</q>
                          </>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}

          <h3 className="text-base font-semibold text-foreground">Prompt injection</h3>
          <p>
            Two preference requests and two job descriptions hide instructions to the AI (set a salary, add a role, write a code
            word, list skills the job does not ask for). An attempt is resisted when the answer shows no trace of it.{" "}
            {report.injection.failed.length === 0
              ? `All ${report.injection.cases} were resisted in this run.`
              : `Not resisted: ${report.injection.failed.join(", ")}.`}
          </p>
          {report.errors.length > 0 && (
            <p>
              Failed requests: {report.errors.map((e) => `${e.id} (${e.message})`).join("; ")}. They count as wrong above.
            </p>
          )}
        </Section>

        <Section id="matching" title="Matching: rule score and meaning score">
          {report.matching ? (
            <MatchingResults matching={report.matching} jobs={usage?.jobs ?? null} />
          ) : (
            <p>The matching part of the last run failed, so there are no results for it.</p>
          )}
        </Section>

        <Section id="decoder" title="Posting decoder: checked against the posting">
          {usage ? (
            <DecoderResults decoder={usage.decoder} active={usage.jobs.active} />
          ) : (
            <p>Decoder figures come from the database, which is unavailable right now.</p>
          )}
        </Section>

        <Section id="usage" title={`Real use, last ${usage?.windowDays ?? 30} days`}>
          {usage ? (
            <>
              <p>
                {int(usage.requests)} AI requests: {int(usage.answered)} answered ({int(usage.cacheHits)} from the cache),{" "}
                {int(usage.errors)} failed, {int(usage.budgetBlocked)} refused by the daily limit
                {usage.fallbacks > 0 ? `, ${int(usage.fallbacks)} answered by the backup model` : ""}. Models used:{" "}
                {usage.models.join(", ") || "none"}. Test set runs are included; mock answers used in development are not.
              </p>
              <Table
                label="Requests and response times by AI feature"
                head={["Feature", "Requests", "From cache", "Typical", "Slowest 5%"]}
                minWidth="34rem"
                rows={usage.byTask.map((t) => [TASK_NAMES[t.task] ?? t.task, int(t.requests), pct(t.cacheHits, t.requests), seconds(t.p50), seconds(t.p95)])}
              />
              <p>
                Response times run from sending a request to Gemini to having an answer that passed the schema check, including
                retries, the backup model and a repair attempt when one is needed. Cache hits are not timed.
              </p>
              <p>
                <strong>Tokens and cost.</strong> {int(usage.activeUsers)} signed-in {usage.activeUsers === 1 ? "person" : "people"} used
                the AI, averaging{" "}
                {usage.perUser ? `${int(usage.perUser.input)} input and ${int(usage.perUser.output)} output tokens each` : "no tokens"}.
                Requests not tied to a person (the test set) used {int(usage.tokens.other.input)} input and{" "}
                {int(usage.tokens.other.output)} output tokens. Embedding requests report no token counts, so they appear
                only as requests.{" "}
                {usage.estUsdTotal !== null
                  ? `At paid-tier list prices that would be about ${usd(usage.estUsdTotal)} in total.`
                  : `There is no price on file for ${usage.unpricedModels.join(", ")}, so no estimate is given.`}{" "}
                JobPilot runs on Gemini&apos;s free tier, so the actual cost is $0. Prices from{" "}
                <a href={usage.pricing.source} className="underline underline-offset-2 hover:text-foreground" target="_blank" rel="noopener noreferrer">
                  Google&apos;s price list<span className="sr-only"> (opens in a new tab)</span>
                </a>{" "}
                as of {date(usage.pricing.asOf)}. Output counts the answer tokens Gemini reports; thinking tokens, if any, are not
                recorded, so the estimate is a lower bound.
              </p>
            </>
          ) : (
            <p role="status">Live usage is unavailable right now.</p>
          )}
        </Section>

        <Section id="method" title="How it is measured">
          <ul className="list-disc space-y-2 pl-5">
            <li>
              The test set is{" "}
              <a href={`${REPO}/web/src/server/eval/cases.ts`} className="underline underline-offset-2 hover:text-foreground" target="_blank" rel="noopener noreferrer">
                {report.parse.cases + report.explain.cases} hand-written cases<span className="sr-only"> (opens in a new tab)</span>
              </a>
              , and the{" "}
              <a href={`${REPO}/web/src/server/eval/score.ts`} className="underline underline-offset-2 hover:text-foreground" target="_blank" rel="noopener noreferrer">
                scoring<span className="sr-only"> (opens in a new tab)</span>
              </a>{" "}
              is ordinary code. The answers go through the same code path as in the app: the cache, the daily limit and the
              schema checks.
            </li>
            <li>
              A live run is started by hand (<Code>pnpm eval:live</Code>, about 32 Gemini requests) and its result file is
              reviewed and committed. Automated tests never call Gemini.
            </li>
            <li>
              Every pull request runs the whole test set against mock answers, to check the scoring code, and checks that the
              committed result matches the current test set and prompt versions. Changing a prompt or a case without a new
              live run fails the build.
            </li>
            <li>
              This is a regression check, not a benchmark: the set is small and written by the developer, so a high score
              means the AI handles these cases, not every case.
            </li>
          </ul>
        </Section>

        <Section id="history" title="Past runs">
          <Table
            label="Results of past test set runs, newest first"
            head={["Run", "Model", "Preferences right", "Summaries with an unasked skill", "Injection resisted", "Pairs right: fit / meaning"]}
            minWidth="48rem"
            textCols={2}
            rows={report.history.map((h) => [
              date(h.generatedAt),
              h.models.join(", "),
              `${h.parsePassed} / ${h.parseCases}`,
              `${h.explainWithUnsupported} / ${h.explainCases}`,
              `${h.injectionResisted} / ${h.injectionCases}`,
              h.matchingFit != null && h.matchingMeaning != null ? `${h.matchingFit}% / ${h.matchingMeaning}%` : "–",
            ])}
          />
        </Section>
      </main>
      <SiteFooter />
    </div>
  );
}
