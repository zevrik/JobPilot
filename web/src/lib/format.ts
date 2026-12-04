import type { JobFlag, MatchJob, ParsedPreferences } from "@/lib/api-types";

/** "$120k–$150k", "€90k+", or null when the posting gives no salary. */
export function formatSalary(job: Pick<MatchJob, "salaryMin" | "salaryMax" | "currency">): string | null {
  const { salaryMin, salaryMax } = job;
  if (salaryMin === null && salaryMax === null) return null;
  const symbol = { USD: "$", EUR: "€", GBP: "£", CAD: "C$", INR: "₹" }[job.currency ?? "USD"] ?? "";
  const fmt = (n: number) => (n >= 1000 ? `${symbol}${Math.round(n / 1000)}k` : `${symbol}${n}`);
  if (salaryMin !== null && salaryMax !== null && salaryMin !== salaryMax) {
    return `${fmt(salaryMin)}–${fmt(salaryMax)}`;
  }
  const one = salaryMin ?? salaryMax;
  return one === null ? null : `${fmt(one)}${salaryMax === null ? "+" : ""}`;
}

/** "today", "3 days ago", "5 weeks ago". */
export function timeAgo(iso: string | null, now: Date = new Date()): string | null {
  if (!iso) return null;
  const days = Math.floor((now.getTime() - new Date(iso).getTime()) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "1 day ago";
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.floor(days / 7)} weeks ago`;
  return `${Math.floor(days / 30)} months ago`;
}

/** Skills the user asked for or has, used to highlight overlap on a job. */
export function targetSkillSet(preferences: ParsedPreferences | undefined, profileSkills: string[] | undefined) {
  return new Set(
    [
      ...(preferences?.must_have_skills ?? []),
      ...(preferences?.nice_to_have_skills ?? []),
      ...(profileSkills ?? []),
    ].map((s) => s.toLowerCase()),
  );
}

/** Job skills that overlap the user's targets, must-haves first. */
export function matchedSkills(jobSkills: string[], targets: Set<string>, limit = 3): string[] {
  return jobSkills.filter((s) => targets.has(s.toLowerCase())).slice(0, limit);
}

export type QualityLevel = "good" | "check" | "stale";

/** Quality badge level from stored pipeline flags and quality score. */
export function qualityLevel(flags: JobFlag[], qualityScore: number): QualityLevel {
  if (flags.some((f) => f.flag_type === "stale")) return "stale";
  if (flags.length > 0 || qualityScore < 80) return "check";
  return "good";
}

export const QUALITY_LABEL: Record<QualityLevel, string> = {
  good: "Good",
  check: "Check",
  stale: "Likely stale",
};

/** Score breakdown parts with their maximum points (from the ranking spec). */
export const SCORE_PARTS = [
  { key: "skill_overlap", label: "Skill overlap", max: 40 },
  { key: "role_match", label: "Role match", max: 20 },
  { key: "work_mode_location", label: "Work mode & location", max: 15 },
  { key: "freshness", label: "Freshness", max: 10 },
  { key: "quality", label: "Posting quality", max: 15 },
] as const;

/** Compact number: 1,284 / 12.9K. */
export function compactNumber(n: number): string {
  return n >= 10_000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, "")}K` : n.toLocaleString("en-US");
}

/** A Date as a local calendar date for <input type="date"> (YYYY-MM-DD). */
export function toDateInputValue(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** "3 Dec 2026" for an ISO time, in the viewer's time zone; null when missing or invalid. */
export function formatDay(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}
