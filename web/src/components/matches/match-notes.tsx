"use client";

import { CalendarCheck, Loader2, NotebookPen, Send } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { useUpdateMatch } from "@/lib/api-client";
import type { MatchItem } from "@/lib/api-types";
import { formatDay, toDateInputValue } from "@/lib/format";
import { NOTES_MAX } from "@/lib/limits";

/**
 * Private notes and the applied date for one job (in the job drawer). Mount with key={match.id} so the draft
 * resets when another job opens.
 */
export function MatchNotes({ match }: { match: MatchItem }) {
  const { toast } = useToast();
  const update = useUpdateMatch();
  const [draft, setDraft] = useState(match.notes ?? "");
  const saved = match.notes ?? "";
  const dirty = draft.trim() !== saved.trim();
  const applied = match.status === "applied";
  const appliedDay = match.appliedAt ? toDateInputValue(new Date(match.appliedAt)) : "";
  const today = toDateInputValue(new Date());

  const saveNotes = () =>
    update.mutate(
      { id: match.id, notes: draft.trim() || null },
      { onSuccess: () => toast({ kind: "success", title: draft.trim() ? "Notes saved" : "Notes cleared" }) },
    );

  const markApplied = () =>
    update.mutate(
      { id: match.id, status: "applied" },
      { onSuccess: () => toast({ kind: "success", title: "Marked as applied", description: "Find it under Applied on the Saved page." }) },
    );

  const setAppliedDay = (value: string) => {
    if (!value || value === appliedDay || value > today) return;
    update.mutate(
      { id: match.id, appliedAt: value },
      { onSuccess: () => toast({ kind: "success", title: `Applied date set to ${formatDay(`${value}T12:00:00Z`)}` }) },
    );
  };

  const savingNotes = update.isPending && update.variables?.notes !== undefined;

  return (
    <section aria-labelledby="notes-h" className="space-y-3 rounded-lg border border-border p-4">
      <h3 id="notes-h" className="flex items-center gap-2 text-sm font-semibold">
        <NotebookPen className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        Your notes
      </h3>

      {applied ? (
        <div className="flex flex-wrap items-center gap-2">
          <CalendarCheck className="h-4 w-4 text-success" aria-hidden="true" />
          <label htmlFor={`applied-on-${match.id}`} className="text-sm">
            Applied on
          </label>
          <Input
            id={`applied-on-${match.id}`}
            type="date"
            className="h-9 w-auto"
            max={today}
            min="2000-01-01"
            defaultValue={appliedDay}
            key={appliedDay}
            onBlur={(e) => setAppliedDay(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") setAppliedDay(e.currentTarget.value);
            }}
            disabled={update.isPending}
          />
          {!appliedDay && <span className="text-xs text-muted-foreground">Pick the day you applied.</span>}
        </div>
      ) : (
        <Button size="sm" variant="outline" onClick={markApplied} disabled={update.isPending}>
          <Send className="h-4 w-4" aria-hidden="true" />
          Mark as applied
        </Button>
      )}

      <div>
        <label htmlFor={`notes-${match.id}`} className="sr-only">
          Notes for {match.job.title}
        </label>
        <Textarea
          id={`notes-${match.id}`}
          value={draft}
          maxLength={NOTES_MAX}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Recruiter name, salary discussed, interview dates… Only you can see this."
          aria-describedby={`notes-count-${match.id}`}
        />
        <div className="mt-2 flex items-center justify-between gap-2">
          <span id={`notes-count-${match.id}`} className="text-xs tabular-nums text-muted-foreground">
            {draft.length.toLocaleString()} / {NOTES_MAX.toLocaleString()} characters
          </span>
          <Button size="sm" onClick={saveNotes} disabled={!dirty || update.isPending}>
            {savingNotes && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            Save notes
          </Button>
        </div>
      </div>
    </section>
  );
}
