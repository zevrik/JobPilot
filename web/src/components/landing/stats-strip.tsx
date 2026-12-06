"use client";

import { CountUp } from "@/components/motion/primitives";
import { Skeleton } from "@/components/ui/skeleton";
import { usePipelineStatus } from "@/lib/api-client";
import { timeAgo } from "@/lib/format";

/** Live numbers from GET /api/pipeline/status. Nothing here is hard-coded. */
export function StatsStrip() {
  const status = usePipelineStatus();

  if (status.isError) {
    return <p className="text-center text-sm text-muted-foreground">Live pipeline stats are unavailable right now.</p>;
  }

  const d = status.data;
  const lastRun = d?.latestRun ? timeAgo(d.latestRun.finishedAt ?? d.latestRun.startedAt) : null;
  const items = d
    ? [
        { label: "Open jobs tracked", value: <CountUp value={d.counts.activeJobs} duration={1} /> },
        { label: "Companies", value: <CountUp value={d.counts.distinctCompanies} duration={1} /> },
        { label: "Job board sources", value: <CountUp value={d.counts.distinctSources} duration={1} /> },
        { label: "Last pipeline run", value: lastRun ?? "Not yet" },
      ]
    : null;

  return (
    <dl className="grid grid-cols-2 gap-6 sm:grid-cols-4" aria-busy={!items}>
      {(items ?? Array.from({ length: 4 }, () => null)).map((item, i) => (
        <div key={item?.label ?? i} className="flex flex-col-reverse items-center text-center">
          {item ? (
            <>
              {/* dt first in the DOM for valid markup; shown below the number. */}
              <dt className="mt-1 text-sm text-muted-foreground">{item.label}</dt>
              <dd className="text-2xl font-semibold tabular-nums tracking-tight sm:text-3xl">{item.value}</dd>
            </>
          ) : (
            <>
              <Skeleton className="mx-auto mt-2 h-4 w-28" />
              <Skeleton className="mx-auto h-8 w-20" />
            </>
          )}
        </div>
      ))}
    </dl>
  );
}
