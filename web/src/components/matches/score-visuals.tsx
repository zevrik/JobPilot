import { AlertTriangle, CheckCircle2, Clock } from "lucide-react";

import { Tooltip } from "@/components/ui/tooltip";
import type { JobFlag, ScoreBreakdown } from "@/lib/api-types";
import { QUALITY_LABEL, SCORE_PARTS, qualityLevel } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * Circular fit-score meter (0-100): accent arc over a lighter track of the same hue,
 * with the number in a text token. role="img" + label gives the value to screen readers.
 */
export function ScoreRing({ score, size = 56 }: { score: number; size?: number }) {
  const stroke = 6;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const value = Math.max(0, Math.min(100, score));
  return (
    <div
      role="img"
      aria-label={`Fit score ${Math.round(value)} out of 100`}
      className="relative shrink-0"
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className="stroke-chart-track" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${(value / 100) * c} ${c}`}
          className="stroke-chart"
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-sm font-semibold">
        {Math.round(value)}
      </span>
    </div>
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
    <dl className="space-y-3">
      {SCORE_PARTS.map((part) => {
        const value = breakdown[part.key] ?? 0;
        const pct = Math.max(0, Math.min(100, (value / part.max) * 100));
        return (
          <div key={part.key}>
            <div className="flex items-baseline justify-between text-sm">
              <dt className="text-muted-foreground">{part.label}</dt>
              <dd className="font-medium tabular-nums">
                {value.toFixed(value % 1 === 0 ? 0 : 1)}
                <span className="text-muted-foreground"> / {part.max}</span>
              </dd>
            </div>
            <div className="mt-1.5 h-2 rounded-full bg-chart-track" aria-hidden="true">
              <div className="h-2 rounded-l-sm rounded-r-[4px] bg-chart" style={{ width: `${pct}%` }} />
            </div>
          </div>
        );
      })}
    </dl>
  );
}
