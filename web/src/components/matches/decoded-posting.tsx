import { AlertTriangle, ScanSearch } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import type { DecodedLine, DecodedSignal, DecodedSummary, JobDecoding, MatchJob, SignalTone } from "@/lib/api-types";
import { formatSalary, formatSalaryRange } from "@/lib/format";

const TONE_VARIANT: Record<SignalTone, "warning" | "success" | "outline"> = {
  caution: "warning",
  plus: "success",
  info: "outline",
};

function SignalBadge({ signal }: { signal: DecodedSignal }) {
  return (
    <Badge variant={TONE_VARIANT[signal.tone]} className="gap-1 font-normal">
      {signal.tone === "caution" && <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />}
      {signal.label}
    </Badge>
  );
}

/** Up to `max` decoder signals on a match card, then "+N more". */
export function SignalChips({ decoded, max = 3 }: { decoded: DecodedSummary | null | undefined; max?: number }) {
  const signals = decoded?.signals ?? [];
  if (signals.length === 0) return null;
  const shown = signals.slice(0, max);
  return (
    <ul className="mt-2 flex flex-wrap items-center gap-1.5" aria-label="Signals in the posting">
      {shown.map((s) => (
        <li key={s.kind}>
          <SignalBadge signal={s} />
        </li>
      ))}
      {signals.length > shown.length && (
        <li className="text-xs text-muted-foreground">+{signals.length - shown.length} more</li>
      )}
    </ul>
  );
}

/**
 * The salary to show on a card: the board's salary fields, else the salary the decoder found in the posting text, else
 * an estimate from similar postings (labelled as one).
 */
export function SalaryBadge({ job }: { job: MatchJob }) {
  const listed = formatSalary(job);
  if (listed) return <Badge variant="secondary">{listed}</Badge>;
  const stated = job.decoded?.statedSalary;
  if (stated) return <Badge variant="secondary">{formatSalaryRange(stated)}</Badge>;
  const est = job.decoded?.estimate;
  if (!est) return null;
  return (
    <Badge variant="outline" className="font-normal">
      Est. {formatSalaryRange({ min: est.low, max: est.high, currency: est.currency })}
      <span className="sr-only">, estimated from {est.n} similar postings that state a salary</span>
    </Badge>
  );
}

function Lines({ id, title, lines }: { id: string; title: string; lines: DecodedLine[] }) {
  if (lines.length === 0) return null;
  return (
    <div>
      <h4 id={id} className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {title}
      </h4>
      <ul className="mt-1.5 space-y-2" aria-labelledby={id}>
        {lines.map((l) => (
          <li key={l.item} className="text-sm">
            {l.item}
            <q className="mt-0.5 block text-xs text-muted-foreground">{l.quote}</q>
          </li>
        ))}
      </ul>
    </div>
  );
}

function SalaryLine({ decoding }: { decoding: JobDecoding }) {
  const { statedSalary: stated, estimate } = decoding;
  if (stated) {
    return (
      <p className="text-sm">
        <span className="font-medium">{formatSalaryRange(stated)}</span> stated in the posting
        <q className="mt-0.5 block text-xs text-muted-foreground">{stated.quote}</q>
      </p>
    );
  }
  if (estimate) {
    return (
      <p className="text-sm">
        No salary stated. Similar postings that state one ({estimate.basis}, {estimate.n} postings) list a median of{" "}
        <span className="font-medium">{formatSalaryRange({ min: estimate.low, max: estimate.high, currency: estimate.currency })}</span>{" "}
        a year. This is an estimate, not an offer.
      </p>
    );
  }
  return <p className="text-sm text-muted-foreground">No salary stated, and too few similar postings state one to estimate it.</p>;
}

/** Job drawer section: must-haves, nice-to-haves, signals and salary, each with the words it came from. */
export function DecodedPosting({ decoding, loading }: { decoding: JobDecoding | null | undefined; loading?: boolean }) {
  return (
    <section aria-labelledby="decoded-h">
      <h3 id="decoded-h" className="flex items-center gap-2 text-sm font-semibold">
        <ScanSearch className="h-4 w-4 text-primary" aria-hidden="true" />
        Decoded posting
      </h3>
      {decoding === undefined && loading ? (
        <div className="mt-2 space-y-2">
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      ) : !decoding ? (
        <p className="mt-2 text-sm text-muted-foreground">
          Not decoded yet. New postings are read overnight, a few hundred a night.
        </p>
      ) : (
        <div className="mt-2 space-y-4">
          <p className="text-xs leading-relaxed text-muted-foreground">
            Read once by AI from the posting. Every line shows the words it came from, and code removed any line whose
            words are not in the posting{decoding.dropped > 0 ? ` (${decoding.dropped} removed here)` : ""}. Check the
            posting before relying on it.
          </p>
          {decoding.signals.length > 0 && (
            <div>
              <h4 id="decoded-signals-h" className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Signals
              </h4>
              <ul className="mt-1.5 space-y-2" aria-labelledby="decoded-signals-h">
                {decoding.signals.map((s) => (
                  <li key={s.kind} className="text-sm">
                    <SignalBadge signal={s} />
                    <q className="mt-0.5 block text-xs text-muted-foreground">{s.quote}</q>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <Lines id="decoded-must-h" title="Must-haves" lines={decoding.mustHave} />
          <Lines id="decoded-nice-h" title="Nice to have" lines={decoding.niceToHave} />
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Salary</h4>
            <div className="mt-1.5">
              <SalaryLine decoding={decoding} />
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
