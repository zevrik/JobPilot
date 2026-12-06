"use client";

import {
  ArrowRight,
  Check,
  ExternalLink,
  FileText,
  Gauge,
  Lightbulb,
  Loader2,
  MapPin,
  Trash2,
  Wifi,
  X,
} from "lucide-react";
import { m } from "motion/react";
import Link from "next/link";
import { useRef, useState } from "react";

import { PageHeader } from "@/components/layout/page-parts";
import { ENTER, GrowBar, staggerDelay } from "@/components/motion/primitives";
import { ScoreBars, ScoreRing } from "@/components/matches/score-visuals";
import { ResumeUpload } from "@/components/resume/resume-upload";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import {
  readResumeRole,
  useDeleteResume,
  usePreferences,
  useResumes,
  useResumeScore,
  writeResumeRole,
} from "@/lib/api-client";
import type { ResumeScoreData, SavedResume } from "@/lib/api-types";
import { timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";

const SECTION_ROWS = [
  { key: "experience", label: "Experience section" },
  { key: "education", label: "Education section" },
  { key: "skills", label: "Skills section" },
  { key: "projectsOrSummary", label: "Projects or summary section" },
] as const;

function YesNo({ ok, yes, no }: { ok: boolean; yes: string; no: string }) {
  return ok ? (
    <span className="inline-flex items-center gap-1 text-success">
      <Check className="h-4 w-4" aria-hidden="true" />
      {yes}
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 text-danger">
      <X className="h-4 w-4" aria-hidden="true" />
      {no}
    </span>
  );
}

/** Save up to 4 resumes, score any (or all) of them for a role, and compare the saved scores. */
export function ResumeView() {
  const { toast } = useToast();
  const resumes = useResumes();
  const preferences = usePreferences();
  const scoreResume = useResumeScore();
  const remove = useDeleteResume();
  const resultRef = useRef<HTMLDivElement>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);
  const [scoringAll, setScoringAll] = useState<{ done: number; total: number } | null>(null);
  // Rendered only after client-side auth resolves, so localStorage is available here.
  const [roleInput, setRoleInput] = useState<string>(() => readResumeRole());

  const list = resumes.data?.resumes ?? [];
  const limit = resumes.data?.limit ?? 4;
  const selected = list.find((r) => r.id === selectedId) ?? list.find((r) => r.active) ?? list[0] ?? null;
  const prefRoles = preferences.data?.parsed?.roles ?? [];
  const role = roleInput.trim() || prefRoles[0] || "";
  const busy = scoreResume.isPending || scoringAll !== null;
  const shown: ResumeScoreData | null = selected?.lastScore ?? null;
  const scored = list.filter((r) => r.lastScore);

  const onScore = () => {
    if (!role || !selected) return;
    writeResumeRole(role);
    scoreResume.mutate(
      { role, resumeId: selected.id },
      { onSuccess: () => requestAnimationFrame(() => resultRef.current?.focus()) },
    );
  };

  const onScoreAll = async () => {
    if (!role || list.length === 0) return;
    writeResumeRole(role);
    setScoringAll({ done: 0, total: list.length });
    let failed = 0;
    for (const [i, r] of list.entries()) {
      try {
        await scoreResume.mutateAsync({ role, resumeId: r.id });
      } catch {
        failed += 1;
      }
      setScoringAll({ done: i + 1, total: list.length });
    }
    setScoringAll(null);
    toast({
      kind: failed ? "error" : "success",
      title: failed ? `Scored ${list.length - failed} of ${list.length} resumes` : `Scored ${list.length} resumes for ${role}`,
    });
  };

  const onDelete = (r: SavedResume) => {
    if (confirmDelete !== r.id) {
      setConfirmDelete(r.id);
      return;
    }
    remove.mutate(r.id, {
      onSuccess: () => {
        setConfirmDelete(null);
        if (selectedId === r.id) setSelectedId(null);
        toast({ kind: "info", title: `Deleted "${r.name}"` });
      },
    });
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Resume score"
        description="Save up to 4 resumes, score them for a role against today's real postings, and compare. The resume marked “In use” ranks your matches."
      />

      <Card className="p-5">
        <div className="flex items-center gap-2">
          <FileText className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
          <h2 className="text-base font-semibold">1. Your resumes</h2>
          <span className="text-sm text-muted-foreground">
            ({list.length} of {limit})
          </span>
        </div>

        {resumes.isPending ? (
          <Skeleton className="mt-4 h-28 w-full" />
        ) : (
          <>
            {list.length > 0 && (
              <fieldset className="mt-4">
                <legend className="sr-only">Resume to score</legend>
                <div className="grid gap-3 md:grid-cols-2">
                  {list.map((r) => {
                    const isSel = selected?.id === r.id;
                    return (
                      <div
                        key={r.id}
                        className={cn(
                          "rounded-lg border p-3 transition-colors focus-within:ring-2 focus-within:ring-ring",
                          isSel ? "border-primary bg-accent" : "border-border",
                        )}
                      >
                        <label className="flex cursor-pointer items-start gap-3">
                          <input
                            type="radio"
                            name="score-resume"
                            className="mt-1 accent-primary"
                            checked={isSel}
                            onChange={() => setSelectedId(r.id)}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-2">
                              <span className="truncate font-medium">{r.name}</span>
                              {r.active && <Badge variant="accent">In use</Badge>}
                            </span>
                            <span className="block text-xs text-muted-foreground">
                              {r.chars.toLocaleString()} characters · {r.extractedSkills.length} skill{r.extractedSkills.length === 1 ? "" : "s"} · added {timeAgo(r.createdAt)}
                            </span>
                            <span className="mt-1 block text-xs">
                              {r.lastScore ? (
                                r.lastScore.score !== null ? (
                                  <>
                                    Scored <strong>{r.lastScore.score}</strong> for {r.scoreRole} · {timeAgo(r.scoredAt)}
                                  </>
                                ) : (
                                  <>Not enough postings for {r.scoreRole}</>
                                )
                              ) : (
                                <span className="text-muted-foreground">Not scored yet</span>
                              )}
                            </span>
                          </span>
                          {r.lastScore && r.lastScore.score !== null && (
                            <ScoreRing score={r.lastScore.score} size={44} label={`${r.name} score`} />
                          )}
                        </label>
                        <div className="mt-2 flex justify-end">
                          <Button
                            size="sm"
                            variant={confirmDelete === r.id ? "destructive" : "ghost"}
                            onClick={() => onDelete(r)}
                            onBlur={() => setConfirmDelete((c) => (c === r.id ? null : c))}
                            disabled={remove.isPending}
                            aria-label={confirmDelete === r.id ? `Confirm delete ${r.name}` : `Delete ${r.name}`}
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                            {confirmDelete === r.id ? "Confirm delete" : "Delete"}
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </fieldset>
            )}
            <div className="mt-4">
              <ResumeUpload
                compact={list.length > 0}
                disabled={list.length >= limit}
                disabledReason={`You have ${limit} saved resumes. Delete one to upload another.`}
                onUploaded={(d) => {
                  setSelectedId(d.resume.id);
                  scoreResume.reset();
                }}
                label={list.length > 0 ? "Add another resume (PDF)" : undefined}
              />
            </div>
          </>
        )}
      </Card>

      <Card className="p-5">
        <div className="flex items-center gap-2">
          <Gauge className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
          <h2 className="text-base font-semibold">2. Target role</h2>
        </div>
        {prefRoles.length > 0 && (
          <div className="mt-3">
            <p className="text-sm text-muted-foreground" id="pref-roles-label">
              From your preferences
            </p>
            <div className="mt-2 flex flex-wrap gap-2" role="group" aria-labelledby="pref-roles-label">
              {prefRoles.map((r) => {
                const active = role.toLowerCase() === r.toLowerCase();
                return (
                  <Button key={r} size="sm" variant={active ? "default" : "outline"} aria-pressed={active} onClick={() => setRoleInput(r)}>
                    {r}
                  </Button>
                );
              })}
            </div>
          </div>
        )}
        <div className="mt-4">
          <label htmlFor="resume-role" className="sr-only">
            Role
          </label>
          <Input
            id="resume-role"
            value={roleInput}
            maxLength={80}
            placeholder={prefRoles[0] ? `Or type any role, e.g. ${prefRoles[0]}` : "Type a role, e.g. Backend Engineer"}
            onChange={(e) => setRoleInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && onScore()}
          />
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button onClick={onScore} disabled={!selected || !role || busy}>
            {scoreResume.isPending && !scoringAll ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Gauge className="h-4 w-4" aria-hidden="true" />}
            {selected ? `Score “${selected.name}”` : "Score my resume"}
          </Button>
          {list.length > 1 && (
            <Button variant="outline" onClick={onScoreAll} disabled={!role || busy}>
              {scoringAll && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {scoringAll ? `Scoring ${scoringAll.done + 1} of ${scoringAll.total}…` : `Score all ${list.length} and compare`}
            </Button>
          )}
        </div>
        {list.length === 0 && !resumes.isPending && <p className="mt-2 text-sm text-muted-foreground">Upload a resume first.</p>}
      </Card>

      {scored.length >= 2 && <CompareTable resumes={scored} selectedId={selected?.id ?? null} onSelect={setSelectedId} />}

      {shown && selected && (
        <div ref={resultRef} tabIndex={-1} className="space-y-4 focus:outline-none" aria-label="Resume score results">
          <p className="text-sm text-muted-foreground">
            Results for <strong className="text-foreground">{selected.name}</strong>
            {selected.scoredAt ? `, saved ${timeAgo(selected.scoredAt)}` : ""}. Re-score to refresh them against today&apos;s postings.
          </p>
          <ResumeResults data={shown} />
        </div>
      )}
    </div>
  );
}

/** Side-by-side saved scores; a row is the resume's latest score (roles can differ, so the role is shown). */
function CompareTable({
  resumes,
  selectedId,
  onSelect,
}: {
  resumes: SavedResume[];
  selectedId: number | null;
  onSelect: (id: number) => void;
}) {
  const best = Math.max(...resumes.map((r) => r.lastScore?.score ?? -1));
  return (
    <Card className="p-5">
      <h2 className="text-base font-semibold">Compare your resumes</h2>
      <p className="mt-1 text-sm text-muted-foreground">Latest saved score of each resume. Scores are comparable when the role is the same.</p>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[34rem] text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs text-muted-foreground">
              <th scope="col" className="py-2 pr-3 font-medium">Resume</th>
              <th scope="col" className="py-2 pr-3 font-medium">Role</th>
              <th scope="col" className="py-2 pr-3 text-right font-medium">Score</th>
              <th scope="col" className="py-2 pr-3 text-right font-medium">Skills /70</th>
              <th scope="col" className="py-2 pr-3 text-right font-medium">Wording /15</th>
              <th scope="col" className="py-2 text-right font-medium">Structure /15</th>
            </tr>
          </thead>
          <tbody>
            {resumes.map((r) => {
              const s = r.lastScore as ResumeScoreData;
              const top = s.score !== null && s.score === best;
              return (
                <tr key={r.id} className={cn("border-b border-border last:border-0", selectedId === r.id && "bg-muted")}>
                  <th scope="row" className="py-2 pr-3 text-left font-medium">
                    <button type="button" className="text-left underline-offset-4 hover:underline" onClick={() => onSelect(r.id)}>
                      {r.name}
                    </button>
                    {top && <Badge variant="success" className="ml-2">Best</Badge>}
                  </th>
                  <td className="py-2 pr-3">{r.scoreRole}</td>
                  <td className="py-2 pr-3 text-right font-semibold tabular-nums">{s.score ?? "–"}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{s.breakdown.skills ?? "–"}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{s.breakdown.roleWording}</td>
                  <td className="py-2 text-right tabular-nums">{s.breakdown.structure}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function ResumeResults({ data }: { data: ResumeScoreData }) {
  const pct = (share: number) => Math.round(share * 100);
  const enough = data.score !== null;

  return (
    <>
      <Card className="p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          {enough && <ScoreRing score={data.score ?? 0} size={88} label="Resume score" />}
          <div className="min-w-0">
            <h2 className="text-lg font-semibold">
              {enough ? `Resume score for ${data.role}` : `Not enough postings to score “${data.role}”`}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {enough
                ? `Compared with ${data.postingsAnalyzed.toLocaleString()} active postings with these words in the title, updated nightly.`
                : `Only ${data.postingsAnalyzed} active posting${data.postingsAnalyzed === 1 ? "" : "s"} match. Try a broader title, such as "Software Engineer" or "Data Engineer".`}
              {data.broadened && " Seniority words were left out to find enough postings."}
            </p>
          </div>
        </div>
        <div className="mt-5">
          <ScoreBars
            parts={[
              ...(data.breakdown.skills !== null
                ? [{ key: "skills", label: "Skills employers ask for", value: data.breakdown.skills, max: 70 }]
                : []),
              { key: "role", label: "Role wording", value: data.breakdown.roleWording, max: 15 },
              { key: "structure", label: "Resume structure", value: data.breakdown.structure, max: 15 },
            ]}
          />
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        {data.demand.length > 0 && (
          <Card className="p-5">
            <h3 className="text-base font-semibold">Skills employers ask for</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              The most listed skills in these postings, and whether your resume shows them.
            </p>
            <ul className="mt-4 space-y-3">
              {data.demand.map((d, i) => (
                <li key={d.skill}>
                  <div className="flex items-baseline justify-between gap-2 text-sm">
                    <span className="font-medium">{d.skill}</span>
                    <span className="shrink-0 text-xs">
                      <YesNo ok={d.hasSkill} yes="On your resume" no="Missing" />
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-2">
                    <div className="h-2 flex-1 rounded-full bg-chart-track" aria-hidden="true">
                      <GrowBar pct={pct(d.share)} delay={staggerDelay(i, 0.05)} className="h-2 rounded-l-sm rounded-r-[4px] bg-chart" />
                    </div>
                    <span className="w-28 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
                      in {pct(d.share)}% of postings
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        )}

        <Card className="p-5">
          <h3 className="text-base font-semibold">Resume checks</h3>
          <ul className="mt-4 space-y-2 text-sm">
            {SECTION_ROWS.map((row) => (
              <li key={row.key} className="flex items-center justify-between gap-2">
                <span>{row.label}</span>
                <YesNo ok={data.sections[row.key]} yes="Found" no="Not found" />
              </li>
            ))}
            <li className="flex items-center justify-between gap-2">
              <span>Measurable results (numbers, %, $)</span>
              <YesNo ok={data.quantifiedResults >= 3} yes={`${data.quantifiedResults} found`} no={`${data.quantifiedResults} found, aim for 3+`} />
            </li>
            <li className="flex items-start justify-between gap-2">
              <span>Role words in your resume</span>
              <span className="text-right">
                {data.roleTermsFound.length > 0 && <span className="text-success">{data.roleTermsFound.join(", ")}</span>}
                {data.roleTermsFound.length > 0 && data.roleTermsMissing.length > 0 && " · "}
                {data.roleTermsMissing.length > 0 && <span className="text-danger">missing: {data.roleTermsMissing.join(", ")}</span>}
              </span>
            </li>
          </ul>
        </Card>
      </div>

      <Card className="p-5">
        <div className="flex flex-wrap items-center gap-2">
          <Lightbulb className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
          <h3 className="text-base font-semibold">How to improve it</h3>
          <Badge variant={data.tipsSource === "ai" ? "accent" : "secondary"}>
            {data.tipsSource === "ai" ? "AI tips (Gemini)" : "Rule-based tips"}
          </Badge>
        </div>
        {data.notice && <p className="mt-2 text-sm text-muted-foreground">{data.notice}</p>}
        <ol className="mt-4 space-y-3">
          {data.tips.map((t, i) => (
            <m.li
              key={`${i}-${t.title}`}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ ...ENTER, delay: staggerDelay(i, 0.06) }}
              className="flex gap-3"
            >
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold">
                {i + 1}
              </span>
              <div>
                <p className="text-sm font-medium">{t.title}</p>
                <p className="mt-0.5 text-sm text-muted-foreground">{t.detail}</p>
              </div>
            </m.li>
          ))}
        </ol>
      </Card>

      <section aria-labelledby="jobs-to-apply" className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h3 id="jobs-to-apply" className="text-base font-semibold">
              Jobs to apply for
            </h3>
            <p className="text-sm text-muted-foreground">
              Active {data.role} postings that list the most of your skills and the fewest gaps.
            </p>
          </div>
          <Link href="/app/matches" className="inline-flex items-center gap-1 text-sm font-medium underline-offset-4 hover:underline">
            All ranked matches <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
        {data.jobsToApply.length === 0 ? (
          <Card className="p-5 text-sm text-muted-foreground">
            No active postings for this role list any of your skills yet. Try a broader role or add skills on the Profile page.
          </Card>
        ) : (
          <ol className="space-y-3" aria-label="Jobs to apply for">
            {data.jobsToApply.map((j, i) => (
              <m.li key={j.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ ...ENTER, delay: staggerDelay(i) }}>
                <Card className="p-4">
                  <article className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <h4 className="font-semibold">{j.title}</h4>
                      <p className="text-sm text-muted-foreground">{j.company}</p>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        {j.location && (
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                            {j.location}
                          </span>
                        )}
                        {j.isRemote && (
                          <span className="inline-flex items-center gap-1">
                            <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
                            Remote
                          </span>
                        )}
                        {j.otherLocations > 0 && (
                          <span>
                            +{j.otherLocations} more location{j.otherLocations === 1 ? "" : "s"}
                          </span>
                        )}
                        {j.postedAt && <span>Posted {timeAgo(j.postedAt)}</span>}
                      </div>
                      <p className="mt-2 text-sm">
                        You have <strong>{j.matched.length}</strong> of {j.matched.length + j.missing.length} listed skills
                      </p>
                      <ul className="mt-1.5 flex flex-wrap gap-1.5" aria-label="Listed skills">
                        {j.matched.map((s) => (
                          <li key={s}>
                            <Badge variant="success">
                              <Check className="mr-1 h-3 w-3" aria-hidden="true" />
                              {s}
                            </Badge>
                          </li>
                        ))}
                        {j.missing.map((s) => (
                          <li key={s}>
                            <Badge variant="outline">
                              <span className="sr-only">Missing: </span>
                              {s}
                            </Badge>
                          </li>
                        ))}
                      </ul>
                    </div>
                    <a
                      href={j.applyUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                    >
                      Apply <ExternalLink className="h-4 w-4" aria-hidden="true" />
                      <span className="sr-only">to {j.title} at {j.company} (opens in a new tab)</span>
                    </a>
                  </article>
                </Card>
              </m.li>
            ))}
          </ol>
        )}
      </section>
    </>
  );
}
