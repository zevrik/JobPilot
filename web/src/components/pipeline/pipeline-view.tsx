"use client";

import { Activity, CheckCircle2, CircleAlert, Clock } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";

import { EmptyState, ErrorState, PageHeader } from "@/components/layout/page-parts";
import { CountUp, GrowBar } from "@/components/motion/primitives";
import { formatDuration, runStats } from "@/components/pipeline/run-stats";
import { RunsChart, type ChartPoint } from "@/components/pipeline/runs-chart";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { usePipelineStatus } from "@/lib/api-client";
import type { PipelineStatus } from "@/lib/api-types";
import { timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";

const METRICS = [
  { key: "fetched", label: "Jobs fetched", format: (v: number) => Math.round(v).toLocaleString() },
  { key: "duplicates", label: "Duplicates removed", format: (v: number) => Math.round(v).toLocaleString() },
  { key: "flagged", label: "Quality flags", format: (v: number) => Math.round(v).toLocaleString() },
  { key: "durationS", label: "Duration", format: (v: number) => formatDuration(v) },
] as const;
type MetricKey = (typeof METRICS)[number]["key"];

const dateFmt = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
const timeFmt = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });
const dateTimeFmt = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-2xl font-semibold tabular-nums tracking-tight">{value}</dd>
      {hint && <dd className="mt-0.5 text-xs text-muted-foreground">{hint}</dd>}
    </div>
  );
}

/** Horizontal meter: track is a lighter step of the bar's hue. */
function Meter({ label, value, max, display }: { label: string; value: number; max: number; display: string }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="font-medium">{label}</span>
        <span className="tabular-nums">{display}</span>
      </div>
      <div
        className="mt-2 h-2 overflow-hidden rounded-full bg-chart-track"
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={display}
      >
        <GrowBar pct={pct} delay={0.15} className="h-full rounded-full bg-chart" />
      </div>
    </div>
  );
}

function LastRun({ data }: { data: PipelineStatus }) {
  const run = data.latestRun;
  if (!run) return null;
  const s = runStats(run);
  const ok = run.status === "ok";
  const finished = run.finishedAt ?? run.startedAt;
  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-base font-semibold">Last run</h2>
        <Badge variant={ok ? "success" : run.status === "running" ? "warning" : "danger"} className="gap-1">
          {ok ? <CheckCircle2 className="h-3 w-3" aria-hidden="true" /> : <CircleAlert className="h-3 w-3" aria-hidden="true" />}
          {ok ? "Succeeded" : run.status === "running" ? "Running" : `Status: ${run.status}`}
        </Badge>
        <span className="flex items-center gap-1 text-sm text-muted-foreground">
          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
          <time dateTime={finished}>{timeAgo(finished) ?? dateTimeFmt.format(new Date(finished))}</time> · {run.trigger}
        </span>
      </div>
      <dl className="mt-5 grid grid-cols-2 gap-5 sm:grid-cols-4">
        <Stat label="Duration" value={formatDuration(s.durationS)} />
        <Stat label="Fetched" value={<CountUp value={s.fetched} />} hint={`${s.unique.toLocaleString()} unique`} />
        <Stat label="Duplicates" value={<CountUp value={s.duplicates} />} hint="exact + near" />
        <Stat
          label="Flagged"
          value={s.flagged.toLocaleString()}
          hint={Object.entries(s.flagsByType)
            .filter(([, n]) => n > 0)
            .map(([k, n]) => `${n.toLocaleString()} ${k.replace(/_/g, " ")}`)
            .join(" · ") || "none"}
        />
      </dl>
      {s.failedCompanies > 0 && (
        <p className="mt-4 text-sm text-warning">{s.failedCompanies} company boards failed to fetch in this run.</p>
      )}
    </Card>
  );
}

/** Public pipeline telemetry: last run, last 14 runs, and Gemini usage. */
export function PipelineView() {
  const status = usePipelineStatus();
  const [metric, setMetric] = useState<MetricKey>("fetched");
  const m = METRICS.find((x) => x.key === metric) ?? METRICS[0];

  const points: ChartPoint[] = useMemo(() => {
    const runs = [...(status.data?.recentRuns ?? [])].reverse();
    const days = runs.map((r) => dateFmt.format(new Date(r.startedAt)));
    // Several runs on one day would share a label; fall back to the time of day for those.
    const label = (r: (typeof runs)[number], i: number) =>
      days.indexOf(days[i]) !== days.lastIndexOf(days[i]) ? timeFmt.format(new Date(r.startedAt)) : days[i];
    return runs.map((run, i) => ({
      key: String(run.id),
      label: label(run, i),
      detail: `Run #${run.id} · ${dateTimeFmt.format(new Date(run.startedAt))}`,
      value: runStats(run)[metric],
    }));
  }, [status.data, metric]);

  const header = (
    <PageHeader
      title="Pipeline"
      description="The ingestion pipeline pulls public job boards, removes duplicates, and flags low-quality postings."
    />
  );

  if (status.isPending) {
    return (
      <div className="space-y-4">
        {header}
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (status.isError) {
    return (
      <div>
        {header}
        <ErrorState message={status.error.message} onRetry={() => status.refetch()} />
      </div>
    );
  }

  const data = status.data;
  const llm = data.llm;

  return (
    <div className="space-y-4">
      {header}
      {!data.latestRun ? (
        <EmptyState icon={Activity} title="No pipeline runs yet" description="The first scheduled ingestion run will appear here." />
      ) : (
        <>
          <LastRun data={data} />

          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="p-5 lg:col-span-2">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold">Last {points.length} runs</h2>
                <div className="inline-flex flex-wrap rounded-lg border border-border p-0.5" role="radiogroup" aria-label="Chart metric">
                  {METRICS.map((x) => (
                    <button
                      key={x.key}
                      type="button"
                      role="radio"
                      aria-checked={metric === x.key}
                      onClick={() => setMetric(x.key)}
                      className={cn(
                        "rounded-md px-2.5 py-1 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        metric === x.key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted",
                      )}
                    >
                      {x.label}
                    </button>
                  ))}
                </div>
              </div>
              <RunsChart title={m.label} points={points} format={m.format} />
            </Card>

            <Card className="space-y-5 p-5">
              <h2 className="text-base font-semibold">Gemini usage</h2>
              <Meter
                label="Cache hit rate"
                value={Math.round(llm.cacheHitRate * 100)}
                max={100}
                display={`${Math.round(llm.cacheHitRate * 100)}%`}
              />
              <Meter
                label="Live calls today"
                value={llm.liveCallsToday}
                max={llm.dailyBudget}
                display={`${llm.liveCallsToday.toLocaleString()} of ${llm.dailyBudget.toLocaleString()}`}
              />
              <dl className="grid grid-cols-2 gap-4 border-t border-border pt-4">
                <Stat label="LLM requests (all time)" value={<CountUp value={llm.totalEvents} />} />
                <Stat label="Active jobs" value={<CountUp value={data.counts.activeJobs} />} />
                <Stat label="Companies" value={<CountUp value={data.counts.distinctCompanies} />} />
                <Stat label="Sources" value={<CountUp value={data.counts.distinctSources} />} />
              </dl>
              <p className="text-xs text-muted-foreground">
                Repeated requests are served from cache, so they cost nothing and do not count toward the daily limit.
              </p>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
