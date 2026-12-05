/**
 * Run the AI test set (web/src/server/eval/cases.ts) and write the report the public /report-card page shows.
 *
 *   pnpm eval:live   Live Gemini through the production tasks (cache, daily budget, schema checks). About 32
 *                    requests the first time; a repeat with no prompt, model or case change is answered from the
 *                    cache. Writes src/data/ai-eval-report.json: review it and commit it.
 *   pnpm eval:mock   The same harness with the mock answers, no database or network; prints only.
 *
 * Never run by CI or by any automated job: CI runs the harness with mock answers and checks the committed report.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const live = process.argv.includes("--live");
if (live) process.env.LLM_MODE = "live";
const REPORT_PATH = path.join(process.cwd(), "src", "data", "ai-eval-report.json");

async function main() {
  const { runEval, explainInput } = await import("@/server/eval/run");
  const { EVAL_PROMPT_VERSIONS, mockEvalDeps } = await import("@/server/eval/deps");
  const { EvalReportSchema, PreviousHistorySchema, withHistory, percent } = await import("@/server/eval/report");

  let deps = mockEvalDeps();
  if (live) {
    for (const name of ["GEMINI_API_KEY", "GEMINI_MODEL", "DATABASE_URL"]) {
      if (!process.env[name]) throw new Error(`${name} must be set in web/.env.local for a live run.`);
    }
    const { explainMatch, parsePreferences } = await import("@/server/llm/tasks");
    const { embedTexts } = await import("@/server/llm/embed");
    const timed = async <T,>(fn: () => Promise<{ data: T; model: string; cacheHit: boolean }>) => {
      const start = Date.now();
      const res = await fn();
      return { data: res.data, model: res.model, cacheHit: res.cacheHit, ms: Date.now() - start };
    };
    deps = {
      mode: "live",
      promptVersions: EVAL_PROMPT_VERSIONS,
      parse: (text) => timed(() => parsePreferences(text, null)),
      explain: (c) => timed(() => explainMatch({ ...explainInput(c), userId: null })),
      embed: async (kind, texts) => {
        const res = await embedTexts({ task: kind === "query" ? "embedProfile" : "embedJob", kind, texts, userId: null });
        return { vectors: res.vectors, model: res.model, cacheHits: res.cacheHits, liveRequests: res.liveRequests };
      },
    };
  }

  const run = await runEval(deps);
  const summary = [
    `mode ${run.mode}; calls ${run.calls.total} (${run.calls.live} answered now, ${run.calls.cached} from cache, ${run.calls.errors} errors)`,
    `parsing: ${run.parse.passed}/${run.parse.cases} cases fully correct (${percent(run.parse.passed, run.parse.cases)}%)`,
    `explanations: ${run.explain.withUnsupported}/${run.explain.answered} name a skill the job does not list; ${run.explain.unsupportedClaims}/${run.explain.claims} skill claims unsupported`,
    `prompt injection: ${run.injection.resisted}/${run.injection.cases} resisted`,
    `latency (answered now): p50 ${run.latencyMs.p50 ?? "-"} ms, p95 ${run.latencyMs.p95 ?? "-"} ms`,
  ];
  if (run.matching) {
    const m = run.matching.methods;
    const share = (k: "fit" | "words" | "meaning" | "blend") =>
      `${percent(m[k].correct, m[k].pairs)}% of pairs, top pick right for ${Math.round(m[k].topHits * 10) / 10}/${m[k].cases}`;
    summary.push(
      `matching (${run.matching.jobs} jobs, ${run.matching.jobsWithoutListedSkills} name no listed skill; ${run.matching.liveRequests} embedding requests, ${run.matching.cacheHits} cached):`,
      `  fit score ${share("fit")}`,
      `  words     ${share("words")}`,
      `  meaning   ${share("meaning")}`,
      `  blend     ${share("blend")}`,
    );
    for (const c of run.matching.cases) summary.push(`  ${c.id}: fit ${c.fit.toFixed(2)} words ${c.words.toFixed(2)} meaning ${c.meaning.toFixed(2)} blend ${c.blend.toFixed(2)}`);
  }
  console.log(summary.join("\n"));
  for (const f of run.parse.failures) console.log(`  parse ${f.id}: ${f.fields.map((x) => `${x.field} expected ${x.expected}, got ${x.got}`).join("; ")}`);
  for (const f of run.explain.failures) console.log(`  explain ${f.id}: ${f.claims.map((x) => `${x.where} ${x.skill} (${x.problem})`).join("; ")}`);
  for (const e of run.errors) console.log(`  error ${e.id}: ${e.message}`);

  if (!live) {
    console.log("Mock run: nothing written (mock scores are not published).");
    return;
  }
  let previous = null;
  try {
    previous = PreviousHistorySchema.parse(JSON.parse(readFileSync(REPORT_PATH, "utf8")));
  } catch {
    previous = null;
  }
  const report = EvalReportSchema.parse(withHistory(run, previous));
  mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
  writeFileSync(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`Wrote ${path.relative(process.cwd(), REPORT_PATH)}. Review it, then commit it.`);
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (live) {
      const { closePool } = await import("@/server/db");
      await closePool();
    }
  });
