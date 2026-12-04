"use client";

import { FileText, Loader2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { ResumeUpload, SkillPicker } from "@/components/resume/resume-upload";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useResumes, useUpdateResume } from "@/lib/api-client";
import type { SavedResume } from "@/lib/api-types";
import { cn } from "@/lib/utils";

/**
 * Choose which saved resume (and which of its skills) ranking uses, or upload one just to pick skills.
 * On Matches, picking a different resume re-ranks immediately. During onboarding nothing is ranked here:
 * the skills are only saved, and step 3 ("Show my matches") ranks.
 */
export function ResumeRankingPanel({
  canRank,
  onRank,
  variant = "matches",
}: {
  canRank: boolean;
  onRank: () => void;
  variant?: "matches" | "onboarding";
}) {
  const onboarding = variant === "onboarding";
  const resumes = useResumes();
  const update = useUpdateResume();
  const [viewId, setViewId] = useState<number | null>(null);
  const [draft, setDraft] = useState<{ id: number; skills: Set<string> } | null>(null);
  // Shows the newly picked resume as selected while the server switches it.
  const [pendingId, setPendingId] = useState<number | null>(null);

  const list = resumes.data?.resumes ?? [];
  const limit = resumes.data?.limit ?? 4;
  const viewed: SavedResume | null = list.find((r) => r.id === viewId) ?? list.find((r) => r.active) ?? list[0] ?? null;
  const selected = draft && viewed && draft.id === viewed.id ? draft.skills : new Set(viewed?.selectedSkills ?? []);
  const options = viewed ? [...new Set([...viewed.extractedSkills, ...viewed.selectedSkills])] : [];
  const rankAfter = () => {
    if (canRank && !onboarding) onRank();
  };

  const pickResume = (r: SavedResume) => {
    setViewId(r.id);
    setDraft(null);
    if (r.active) return;
    setPendingId(r.id);
    update.mutate({ id: r.id, activate: true }, { onSuccess: rankAfter, onSettled: () => setPendingId(null) });
  };

  const toggle = (skill: string) => {
    if (!viewed) return;
    const next = new Set(selected);
    if (next.has(skill)) next.delete(skill);
    else next.add(skill);
    setDraft({ id: viewed.id, skills: next });
  };

  const applySkills = () => {
    if (!viewed) return;
    update.mutate(
      { id: viewed.id, selectedSkills: options.filter((s) => selected.has(s)), ...(viewed.active ? {} : { activate: true as const }) },
      {
        onSuccess: () => {
          setDraft(null);
          rankAfter();
        },
      },
    );
  };

  return (
    <Card className={cn("p-4 sm:p-5", !onboarding && "mb-4")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FileText className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
          <h2 className="text-base font-semibold">{onboarding ? "Add skills from your resume" : "Rank with your resume"}</h2>
        </div>
        {list.length > 0 && (
          <Link href="/app/resume" className="text-sm font-medium underline-offset-4 hover:underline">
            Score and compare resumes
          </Link>
        )}
      </div>

      {resumes.isPending ? (
        <Skeleton className="mt-4 h-24 w-full" />
      ) : list.length === 0 ? (
        <div className="mt-3">
          <p className="mb-3 text-sm text-muted-foreground">
            {onboarding
              ? "Upload your resume and JobPilot picks out your skills, so you don't have to type them. Nothing is scored."
              : "Upload a resume to pick the skills your matches are ranked by. This only reads skills; nothing is scored."}
          </p>
          <ResumeUpload compact onUploaded={(d) => setViewId(d.resume.id)} />
        </div>
      ) : (
        <>
          <fieldset className="mt-3">
            <legend className="text-sm text-muted-foreground">{onboarding ? "Resume to take skills from" : "Resume used for ranking"}</legend>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {list.map((r) => {
                const isViewed = viewed?.id === r.id;
                return (
                  <label
                    key={r.id}
                    className={cn(
                      "flex cursor-pointer items-start gap-3 rounded-lg border p-3 text-sm transition-colors focus-within:ring-2 focus-within:ring-ring",
                      r.active ? "border-primary bg-accent" : "border-border hover:bg-muted",
                      isViewed && !r.active && "border-foreground/40",
                    )}
                  >
                    <input
                      type="radio"
                      name="ranking-resume"
                      className="mt-1 accent-primary"
                      checked={pendingId !== null ? pendingId === r.id : r.active}
                      disabled={update.isPending}
                      onChange={() => pickResume(r)}
                      onClick={() => setViewId(r.id)}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{r.name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {r.selectedSkills.length} of {r.extractedSkills.length} skill{r.extractedSkills.length === 1 ? "" : "s"} used
                        {r.lastScore && r.lastScore.score !== null ? ` · scored ${r.lastScore.score} for ${r.scoreRole}` : ""}
                      </span>
                    </span>
                    {r.active && <Badge variant="accent">In use</Badge>}
                  </label>
                );
              })}
            </div>
          </fieldset>

          {viewed && (
            <div className="mt-4">
              <p className="text-sm font-medium" id="ranking-skills-label">
                Skills from &ldquo;{viewed.name}&rdquo; to rank with
              </p>
              <p className="mb-2 text-xs text-muted-foreground">Turn off any you don&apos;t want counted.</p>
              <SkillPicker skills={options} selected={selected} onToggle={toggle} label={`Skills from ${viewed.name}`} />
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Button size="sm" onClick={applySkills} disabled={update.isPending || selected.size === 0}>
                  {update.isPending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                  {viewed.active ? (onboarding ? "Save these skills" : "Update matches with these skills") : "Use this resume"}
                </Button>
                {!canRank && !onboarding && (
                  <span className="text-xs text-muted-foreground">Set up your preferences to see ranked matches.</span>
                )}
              </div>
            </div>
          )}

          <details className="mt-4 group">
            <summary className="cursor-pointer text-sm font-medium text-foreground">
              Upload another resume ({list.length} of {limit} saved)
            </summary>
            <div className="mt-3">
              <ResumeUpload
                compact
                disabled={list.length >= limit}
                disabledReason={`You have ${limit} saved resumes. Delete one on the Resume score page first.`}
                onUploaded={(d) => {
                  setViewId(d.resume.id);
                  setDraft(null);
                }}
                label="Drop a resume PDF to pick its skills"
              />
            </div>
          </details>
        </>
      )}
    </Card>
  );
}
