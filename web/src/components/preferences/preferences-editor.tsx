"use client";

import { Bot, Check, Send, User } from "lucide-react";
import { useState } from "react";

import { ChipField } from "@/components/preferences/chip-field";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { useParsePreferences, usePreferences, useSavePreferences } from "@/lib/api-client";
import { EMPTY_PREFERENCES, type ParsedPreferences, type WorkMode } from "@/lib/api-types";
import { cn } from "@/lib/utils";

const MAX_TEXT = 1000;
const EXAMPLE =
  "Remote senior backend role using Python and PostgreSQL, Docker is a plus. Full-time, at least $120k. No gambling companies.";

const WORK_MODES: { value: WorkMode; label: string }[] = [
  { value: "any", label: "Any" },
  { value: "remote", label: "Remote" },
  { value: "hybrid", label: "Hybrid" },
  { value: "onsite", label: "On-site" },
];

/** Left column: describe preferences in plain language; JobPilot parses them with Gemini (cached). */
function DescribeBox() {
  const prefs = usePreferences();
  const parse = useParsePreferences();
  const [text, setText] = useState("");
  const lastText = prefs.data?.rawText ?? "";

  const submit = () => {
    const t = text.trim();
    if (!t) return;
    parse.mutate(t, { onSuccess: () => setText("") });
  };

  return (
    <Card className="flex flex-col p-5">
      <h2 className="text-base font-semibold">Describe what you want</h2>
      <p className="mt-1 text-sm text-muted-foreground">Plain language works. You can fine-tune the result on the right.</p>

      <div className="mt-4 flex-1 space-y-3" aria-live="polite">
        {lastText ? (
          <>
            <div className="flex gap-2">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-muted" aria-hidden="true">
                <User className="h-4 w-4" />
              </span>
              <p className="rounded-xl rounded-tl-sm bg-muted px-3 py-2 text-sm">{lastText}</p>
            </div>
            <div className="flex gap-2">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground" aria-hidden="true">
                <Bot className="h-4 w-4" />
              </span>
              <p className="rounded-xl rounded-tl-sm bg-accent px-3 py-2 text-sm text-accent-foreground">
                {parse.isPending ? "Reading your description…" : "Got it. I turned that into the filters on the right. Edit any chip, then save."}
              </p>
            </div>
          </>
        ) : (
          <p className="rounded-lg border border-dashed border-border p-3 text-sm text-muted-foreground">
            Example: “{EXAMPLE}”
          </p>
        )}
      </div>

      <form
        className="mt-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <label htmlFor="pref-text" className="sr-only">
          Describe the job you want
        </label>
        <Textarea
          id="pref-text"
          value={text}
          maxLength={MAX_TEXT}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit();
          }}
          placeholder="e.g. Remote senior data engineer, Spark and Airflow, no ad tech…"
          rows={3}
        />
        <div className="mt-2 flex items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">
            {text.length}/{MAX_TEXT} · Ctrl+Enter to send
          </span>
          <Button type="submit" size="sm" disabled={!text.trim() || parse.isPending}>
            <Send className="h-4 w-4" aria-hidden="true" />
            {parse.isPending ? "Parsing…" : "Parse"}
          </Button>
        </div>
      </form>
    </Card>
  );
}

/** Right column: structured filters as editable chips. Saving makes no AI call. */
function ChipsPanel({ initial, version }: { initial: ParsedPreferences; version: number }) {
  const save = useSavePreferences();
  const { toast } = useToast();
  const [draft, setDraft] = useState<ParsedPreferences>(initial);
  const [salaryText, setSalaryText] = useState(initial.min_salary === null ? "" : String(initial.min_salary));
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);

  const set = <K extends keyof ParsedPreferences>(key: K, value: ParsedPreferences[K]) =>
    setDraft((d) => ({ ...d, [key]: value }));

  return (
    <Card className="p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold">Your filters</h2>
        {version > 0 && <span className="text-xs text-muted-foreground">Version {version}</span>}
      </div>

      <div className="mt-4 grid gap-4">
        <ChipField label="Target roles" values={draft.roles} onChange={(v) => set("roles", v)} placeholder="Backend Engineer" />
        <ChipField label="Seniority" values={draft.seniority} onChange={(v) => set("seniority", v)} placeholder="senior" />

        <fieldset>
          <legend className="text-sm font-medium">Work mode</legend>
          <div className="mt-1.5 inline-flex flex-wrap rounded-lg border border-border p-1" role="radiogroup" aria-label="Work mode">
            {WORK_MODES.map((m) => (
              <button
                key={m.value}
                type="button"
                role="radio"
                aria-checked={draft.work_mode === m.value}
                onClick={() => set("work_mode", m.value)}
                className={cn(
                  "rounded-md px-3 py-1.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  draft.work_mode === m.value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted",
                )}
              >
                {m.label}
              </button>
            ))}
          </div>
        </fieldset>

        <ChipField label="Locations" values={draft.locations} onChange={(v) => set("locations", v)} placeholder="Berlin" />
        <ChipField label="Must-have skills" tone="positive" values={draft.must_have_skills} onChange={(v) => set("must_have_skills", v)} placeholder="Python" />
        <ChipField label="Nice-to-have skills" values={draft.nice_to_have_skills} onChange={(v) => set("nice_to_have_skills", v)} placeholder="Docker" />
        <ChipField label="Excluded industries" tone="negative" values={draft.excluded_industries} onChange={(v) => set("excluded_industries", v)} placeholder="gambling" />
        <ChipField label="Excluded companies" tone="negative" values={draft.excluded_companies} onChange={(v) => set("excluded_companies", v)} placeholder="Company name" />
        <ChipField label="Words to avoid" tone="negative" values={draft.excluded_terms} onChange={(v) => set("excluded_terms", v)} placeholder="on-call" />
        <ChipField label="Employment types" values={draft.employment_types} onChange={(v) => set("employment_types", v)} placeholder="full-time" />

        <div>
          <label htmlFor="min-salary" className="text-sm font-medium">
            Minimum yearly salary
          </label>
          <Input
            id="min-salary"
            inputMode="numeric"
            className="mt-1.5 max-w-48"
            placeholder="No minimum"
            value={salaryText}
            onChange={(e) => {
              const digits = e.target.value.replace(/[^0-9]/g, "").slice(0, 9);
              setSalaryText(digits);
              set("min_salary", digits ? Number(digits) : null);
            }}
          />
          <p className="mt-1 text-xs text-muted-foreground">Only applied when a posting lists a salary.</p>
        </div>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Button
          onClick={() =>
            save.mutate(draft, { onSuccess: () => toast({ kind: "success", title: "Preferences saved" }) })
          }
          disabled={!dirty || save.isPending}
        >
          <Check className="h-4 w-4" aria-hidden="true" />
          {save.isPending ? "Saving…" : "Save filters"}
        </Button>
        {dirty && <span className="text-sm text-muted-foreground">Unsaved changes</span>}
      </div>
    </Card>
  );
}

/** Two-column preferences editor used by onboarding and the profile page. */
export function PreferencesEditor() {
  const prefs = usePreferences();
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <DescribeBox />
      {prefs.isPending ? (
        <Card className="space-y-4 p-5">
          <Skeleton className="h-5 w-32" />
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </Card>
      ) : (
        // Re-key on version so a fresh parse resets the draft without an effect.
        <ChipsPanel
          key={prefs.data?.version ?? 0}
          initial={prefs.data?.parsed ?? EMPTY_PREFERENCES}
          version={prefs.data?.version ?? 0}
        />
      )}
    </div>
  );
}
