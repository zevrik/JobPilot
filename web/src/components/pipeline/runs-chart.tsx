"use client";

import { m, useReducedMotion } from "motion/react";
import { useId, useState } from "react";

import { EASE_OUT } from "@/components/motion/primitives";
import { niceMax } from "@/components/pipeline/run-stats";
import { cn } from "@/lib/utils";

export interface ChartPoint {
  key: string;
  label: string;
  detail: string;
  value: number;
}

/**
 * Single-series bar chart: one bar per pipeline run, oldest left. Bars are focusable and show
 * a tooltip on hover/focus; a table view carries the same numbers for screen readers.
 */
export function RunsChart({
  title,
  points,
  format,
}: {
  title: string;
  points: ChartPoint[];
  format: (v: number) => string;
}) {
  const id = useId();
  const [active, setActive] = useState<string | null>(null);
  const reduce = useReducedMotion();
  const [asTable, setAsTable] = useState(false);
  const max = niceMax(Math.max(0, ...points.map((p) => p.value)));
  const ticks = [max, max / 2, 0];

  return (
    <figure aria-labelledby={`${id}-cap`}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <figcaption id={`${id}-cap`} className="text-sm font-medium">
          {title}
        </figcaption>
        <button
          type="button"
          onClick={() => setAsTable((t) => !t)}
          aria-pressed={asTable}
          className="rounded-md px-2 py-1 text-xs font-medium text-primary hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {asTable ? "Show chart" : "Show table"}
        </button>
      </div>

      {asTable ? (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted-foreground">
                <th scope="col" className="py-2 pr-4 font-medium">Run</th>
                <th scope="col" className="py-2 text-right font-medium">{title}</th>
              </tr>
            </thead>
            <tbody>
              {points.map((p) => (
                <tr key={p.key} className="border-b border-border last:border-0">
                  <td className="py-2 pr-4">{p.detail}</td>
                  <td className="py-2 text-right tabular-nums">{format(p.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="flex gap-2">
          {/* Y axis */}
          <div className="relative h-44 w-10 shrink-0 text-right text-[11px] tabular-nums text-muted-foreground" aria-hidden="true">
            {ticks.map((t, i) => (
              <span key={t} className="absolute right-0 -translate-y-1/2" style={{ top: `${(i / (ticks.length - 1)) * 100}%` }}>
                {format(t)}
              </span>
            ))}
          </div>
          <div className="min-w-0 flex-1">
            <div className="relative h-44">
              {/* Hairline grid */}
              {ticks.map((t, i) => (
                <div
                  key={t}
                  className={cn("absolute inset-x-0 border-t", i === ticks.length - 1 ? "border-border" : "border-chart-grid")}
                  style={{ top: `${(i / (ticks.length - 1)) * 100}%` }}
                  aria-hidden="true"
                />
              ))}
              <ul className="absolute inset-0 flex items-end justify-around gap-0.5" aria-label={`${title} by run`}>
                {points.map((p, i) => {
                  const h = max > 0 ? (p.value / max) * 100 : 0;
                  const isActive = active === p.key;
                  return (
                    <li key={p.key} className="relative flex h-full flex-1 items-end justify-center">
                      <button
                        type="button"
                        className="group flex h-full w-full max-w-10 items-end justify-center focus-visible:outline-none"
                        aria-label={`${p.detail}: ${format(p.value)}`}
                        onMouseEnter={() => setActive(p.key)}
                        onMouseLeave={() => setActive(null)}
                        onFocus={() => setActive(p.key)}
                        onBlur={() => setActive(null)}
                      >
                        {/* Bars rise from the baseline on load and morph to the new heights when the metric changes. */}
                        <m.span
                          initial={reduce ? false : { height: "0%" }}
                          animate={{ height: `${Math.max(h, p.value > 0 ? 1.5 : 0)}%` }}
                          transition={reduce ? { duration: 0 } : { duration: 0.5, ease: EASE_OUT, delay: Math.min(i, 20) * 0.015 }}
                          className={cn(
                            "block w-full max-w-6 rounded-t bg-chart transition-opacity group-focus-visible:ring-2 group-focus-visible:ring-ring group-focus-visible:ring-offset-2 group-focus-visible:ring-offset-card",
                            active && !isActive && "opacity-60",
                          )}
                        />
                      </button>
                      {isActive && (
                        <span
                          role="tooltip"
                          className="pointer-events-none absolute bottom-full z-10 mb-1 whitespace-nowrap rounded-md border border-border bg-card px-2 py-1 text-xs shadow-card"
                        >
                          <span className="block text-muted-foreground">{p.detail}</span>
                          <span className="font-semibold tabular-nums">{format(p.value)}</span>
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
            <div className="mt-1.5 flex justify-around gap-0.5 text-[11px] text-muted-foreground" aria-hidden="true">
              {points.map((p) => (
                <span key={p.key} className="flex-1 truncate text-center">
                  {p.label}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}
    </figure>
  );
}
