"use client";

import { Loader2, Search, X } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { SEARCH_MAX } from "@/lib/limits";
import { DEFAULT_FILTERS, hasActiveFilters, MIN_SCORE_OPTIONS, type MatchFilters, type MatchSort } from "@/lib/match-filters";
import { cn } from "@/lib/utils";

const SEARCH_DELAY_MS = 300;

const selectClass =
  "h-10 rounded-lg border border-border bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function ToggleChip({ pressed, onClick, children }: { pressed: boolean; onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        "inline-flex h-10 items-center rounded-lg border px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        pressed
          ? "border-primary bg-accent text-accent-foreground"
          : "border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

/** Search box, filter chips and sort for the Matches list. Search waits for a short pause in typing. */
export function MatchFiltersBar({
  filters,
  onChange,
  searching,
}: {
  filters: MatchFilters;
  onChange: (next: MatchFilters) => void;
  /** A new result set is loading (shows a spinner in the search box). */
  searching: boolean;
}) {
  const [text, setText] = useState(filters.q);
  // Follow the URL when it changes from outside the box (Clear filters, back/forward).
  const [lastQ, setLastQ] = useState(filters.q);
  if (filters.q !== lastQ) {
    setLastQ(filters.q);
    setText(filters.q);
  }

  useEffect(() => {
    if (text.trim() === filters.q.trim()) return;
    const t = setTimeout(() => onChange({ ...filters, q: text }), SEARCH_DELAY_MS);
    return () => clearTimeout(t);
  }, [text, filters, onChange]);

  const set = (patch: Partial<MatchFilters>) => onChange({ ...filters, q: text, ...patch });

  return (
    <div role="search" aria-label="Search and filter matches" className="mb-4 flex flex-wrap items-center gap-2">
      <div className="relative min-w-[14rem] flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <input
          type="search"
          value={text}
          maxLength={SEARCH_MAX}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") set({ q: text });
          }}
          placeholder="Search title, company, skill or location"
          aria-label="Search matches"
          className="h-10 w-full rounded-lg border border-border bg-card pl-9 pr-9 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        {searching && (
          <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground" aria-hidden="true" />
        )}
      </div>
      <ToggleChip pressed={filters.remote} onClick={() => set({ remote: !filters.remote })}>
        Remote only
      </ToggleChip>
      <ToggleChip pressed={filters.salary} onClick={() => set({ salary: !filters.salary })}>
        Shows salary
      </ToggleChip>
      <label className="sr-only" htmlFor="filter-min-score">
        Lowest fit score
      </label>
      <select
        id="filter-min-score"
        className={selectClass}
        value={filters.minScore}
        onChange={(e) => set({ minScore: Number(e.target.value) })}
      >
        {MIN_SCORE_OPTIONS.map((v) => (
          <option key={v} value={v}>
            {v === 0 ? "Any score" : `Score ${v}+`}
          </option>
        ))}
      </select>
      <label className="sr-only" htmlFor="filter-sort">
        Sort by
      </label>
      <select
        id="filter-sort"
        className={selectClass}
        value={filters.sort}
        onChange={(e) => set({ sort: e.target.value as MatchSort })}
      >
        <option value="score">Best fit first</option>
        <option value="newest">Newest first</option>
      </select>
      {hasActiveFilters({ ...filters, q: text }) && (
        <Button variant="ghost" onClick={() => onChange(DEFAULT_FILTERS)}>
          <X className="h-4 w-4" aria-hidden="true" />
          Clear filters
        </Button>
      )}
    </div>
  );
}
