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
  Upload,
  Wifi,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRef, useState, type DragEvent } from "react";

import { PageHeader } from "@/components/layout/page-parts";
import { ScoreBars, ScoreRing } from "@/components/matches/score-visuals";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import {
  readResumeRole,
  usePreferences,
  useProfile,
  useResumeScore,
  useUploadResume,
  writeResumeRole,
} from "@/lib/api-client";
import type { ResumeScoreData } from "@/lib/api-types";
import { timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";

const MAX_BYTES = 4 * 1024 * 1024;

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

/** Upload a PDF resume, pick a role, and get a rule-based score, tips and the best jobs to apply for. */
export function ResumeView() {
  const { toast } = useToast();
  const profile = useProfile();
  const preferences = usePreferences();
  const upload = useUploadResume();
  const scoreResume = useResumeScore();
  const inputRef = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const [dragOver, setDragOver] = useState(false);
  // Rendered only after client-side auth resolves, so localStorage is available here.
  const [roleInput, setRoleInput] = useState<string>(() => readResumeRole());

  const prefRoles = preferences.data?.parsed?.roles ?? [];
  const role = roleInput.trim() || prefRoles[0] || "";
  const hasResume = Boolean(profile.data?.resumeText.trim());

  const onFile = (file: File | undefined) => {
    if (!file) return;
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      toast({ kind: "error", title: "Only PDF files are supported" });
      return;
    }
    if (file.size > MAX_BYTES) {
      toast({ kind: "error", title: "The PDF is larger than 4 MB" });
      return;
    }
    upload.mutate(file, {
      onSuccess: (d) => {
        scoreResume.reset();
        toast({
          kind: d.notice ? "info" : "success",
          title: `Read ${d.fileName}: ${d.pages} page${d.pages === 1 ? "" : "s"}, ${d.skills.length} skills found`,
          description: d.notice ?? undefined,
        });
      },
    });
  };

  const onDrop = (e: DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setDragOver(false);
    onFile(e.dataTransfer.files[0]);
  };

  const onScore = () => {
    if (!role) return;
    writeResumeRole(role);
    scoreResume.mutate(role, {
      onSuccess: () => requestAnimationFrame(() => resultRef.current?.focus()),
    });
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Resume score"
        description="Upload your resume, choose a role, and see how it compares with today's real postings for that role, plus the jobs that fit it best."
      />

      <Card className="p-5">
        <div className="flex items-center gap-2">
          <FileText className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
          <h2 className="text-base font-semibold">1. Your resume</h2>
        </div>

        {profile.isPending ? (
          <Skeleton className="mt-4 h-28 w-full" />
        ) : (
          <>
            <label
              htmlFor="resume-file"
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={onDrop}
              className={cn(
                "mt-4 flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-4 py-8 text-center transition-colors focus-within:ring-2 focus-within:ring-ring",
                dragOver ? "border-primary bg-accent" : "border-border hover:bg-muted",
              )}
            >
              {upload.isPending ? (
                <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden="true" />
              ) : (
                <Upload className="h-6 w-6 text-muted-foreground" aria-hidden="true" />
              )}
              <span className="text-sm font-medium">
                {upload.isPending ? "Reading your resume…" : hasResume ? "Upload a new PDF to replace your resume" : "Drop your resume PDF here, or click to choose"}
              </span>
              <span className="text-xs text-muted-foreground">
                PDF with selectable text, up to 4 MB. Only the text is kept; the file is not stored.
              </span>
              <input
                ref={inputRef}
                id="resume-file"
                type="file"
                accept="application/pdf,.pdf"
                className="sr-only"
                disabled={upload.isPending}
                onChange={(e) => {
                  onFile(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </label>

            {hasResume && profile.data && (
              <div className="mt-4 text-sm">
                <p className="text-muted-foreground">
                  On file: {profile.data.resumeText.length.toLocaleString()} characters, {profile.data.skills.length} skills
                  {profile.data.updatedAt ? `, updated ${timeAgo(profile.data.updatedAt)}` : ""}.{" "}
                  <Link href="/app/profile" className="font-medium text-foreground underline underline-offset-4">
                    Edit text and skills
                  </Link>
                </p>
                {profile.data.skills.length > 0 && (
                  <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Skills found in your resume">
                    {profile.data.skills.map((s) => (
                      <li key={s}>
                        <Badge variant="success">{s}</Badge>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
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
        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <div className="flex-1">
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
          <Button onClick={onScore} disabled={!hasResume || !role || scoreResume.isPending}>
            {scoreResume.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Gauge className="h-4 w-4" aria-hidden="true" />}
            {scoreResume.isPending ? "Scoring…" : "Score my resume"}
          </Button>
        </div>
        {!hasResume && !profile.isPending && (
          <p className="mt-2 text-sm text-muted-foreground">Upload a resume first.</p>
        )}
      </Card>

      {scoreResume.data && (
        <div ref={resultRef} tabIndex={-1} className="space-y-4 focus:outline-none" aria-label="Resume score results">
          <ResumeResults data={scoreResume.data} />
        </div>
      )}
    </div>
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
              {data.demand.map((d) => (
                <li key={d.skill}>
                  <div className="flex items-baseline justify-between gap-2 text-sm">
                    <span className="font-medium">{d.skill}</span>
                    <span className="shrink-0 text-xs">
                      <YesNo ok={d.hasSkill} yes="On your resume" no="Missing" />
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-2">
                    <div className="h-2 flex-1 rounded-full bg-chart-track" aria-hidden="true">
                      <div className="h-2 rounded-l-sm rounded-r-[4px] bg-chart" style={{ width: `${pct(d.share)}%` }} />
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
            <li key={`${i}-${t.title}`} className="flex gap-3">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold">
                {i + 1}
              </span>
              <div>
                <p className="text-sm font-medium">{t.title}</p>
                <p className="mt-0.5 text-sm text-muted-foreground">{t.detail}</p>
              </div>
            </li>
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
            {data.jobsToApply.map((j) => (
              <li key={j.id}>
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
              </li>
            ))}
          </ol>
        )}
      </section>
    </>
  );
}
