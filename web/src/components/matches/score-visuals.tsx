import { AlertTriangle, CheckCircle2, Clock } from "lucide-react";

import { CountUp, GrowBar, RingArc } from "@/components/motion/primitives";
import { Tooltip } from "@/components/ui/tooltip";
import type { JobFlag, ScoreBreakdown } from "@/lib/api-types";
import { QUALITY_LABEL, SCORE_PARTS, qualityLevel } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * Circular fit-score meter (0-100): accent arc over a lighter track of the same hue,
 * with the number in a text token. role="img" + label gives the value to screen readers.
 */
export function ScoreRing({ score, size = 56, label = "Fit score" }: { score: number; size?: number; label?: string }) {
  const stroke = 6;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const value = Math.max(0, Math.min(100, score));
  return (
    <div
      role="img"
      aria-label={`${label} ${Math.round(value)} out of 100`}
      className="relative shrink-0"
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className="stroke-chart-track" />
        <RingArc
          cx={size / 2}
          cy={size / 2}
          r={r}
          strokeWidth={stroke}
          length={(value / 100) * c}
          circumference={c}
          className="stroke-chart"
        />
      </svg>
      {/* The ring's role="img" label already gives the value; the digits are decoration. */}
      <span className="absolute inset-0 flex items-center justify-center text-sm font-semibold tabular-nums" aria-hidden="true">
        <CountUp value={Math.round(value)} duration={0.7} />
      </span>
    </div>
  );
}

/** Small "Meaning 74" caption under a fit-score ring; nothing when there is no meaning score. */
export function MeaningCaption({ value }: { value: number | null }) {
  if (value === null) return null;
  return (
    <span className="text-xs tabular-nums text-muted-foreground">
      Meaning {Math.round(value)}
      <span className="sr-only"> out of 100</span>
    </span>
  );
}

const QUALITY_STYLE = {
  good: { icon: CheckCircle2, cls: "bg-success-soft text-success" },
  check: { icon: AlertTriangle, cls: "bg-warning-soft text-warning" },
  stale: { icon: Clock, cls: "bg-danger-soft text-danger" },
} as const;

/** Good / Check / Likely stale badge; its tooltip lists the pipeline's stored flag reasons. */
export function QualityBadge({ flags, qualityScore }: { flags: JobFlag[]; qualityScore: number }) {
  const level = qualityLevel(flags, qualityScore);
  const { icon: Icon, cls } = QUALITY_STYLE[level];
  const tip =
    flags.length > 0 ? (
      <ul className="space-y-1">
        {flags.map((f) => (
          <li key={f.flag_type}>
            <span className="font-medium capitalize">{f.flag_type.replace("_", " ")}:</span> {f.reason}
          </li>
        ))}
      </ul>
    ) : (
      <span>No quality flags. Posting quality score {qualityScore}/100.</span>
    );
  return (
    <Tooltip content={tip} label={`Posting quality: ${QUALITY_LABEL[level]}. Show details`}>
      <span className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium", cls)}>
        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
        {QUALITY_LABEL[level]}
      </span>
    </Tooltip>
  );
}

/**
 * Horizontal bars, one per score part, each against its own maximum (single series, so no
 * legend). 8px bars, rounded data end, value printed at the tip; the list doubles as the table.
 */
export function ScoreBreakdownBars({ breakdown }: { breakdown: Partial<ScoreBreakdown> }) {
  return (
    <ScoreBars
      parts={SCORE_PARTS.map((part) => ({ key: part.key, label: part.label, max: part.max, value: breakdown[part.key] ?? 0 }))}
    />
  );
}

/** Generic version of ScoreBreakdownBars: one bar per part, each against its own maximum. */
export function ScoreBars({ parts }: { parts: { key: string; label: string; value: number; max: number }[] }) {
  return (
    <dl className="space-y-3">
      {parts.map((part) => {
        const value = part.value;
        const pct = Math.max(0, Math.min(100, (value / part.max) * 100));
        return (
          // Valid <dl> grouping: div > dt + dd only, so the bar lives inside the dd.
          <div key={part.key} className="relative">
            <dt className="pr-16 text-sm text-muted-foreground">{part.label}</dt>
            <dd>
              <span className="absolute right-0 top-0 text-sm font-medium tabular-nums">
                {value.toFixed(value % 1 === 0 ? 0 : 1)}
                <span className="text-muted-foreground"> / {part.max}</span>
              </span>
              <div className="mt-1.5 h-2 rounded-full bg-chart-track" aria-hidden="true">
                <GrowBar pct={pct} className="h-2 rounded-l-sm rounded-r-[4px] bg-chart" />
              </div>
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
