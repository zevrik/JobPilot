"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { fetchWithAuth, useAuth } from "@/components/providers/auth-provider";
import { useToast } from "@/components/ui/toast";
import type {
  AskEvent,
  ExplainResult,
  InterviewPrep,
  LearnAnalysis,
  LearnChange,
  LearnDecisionResult,
  LearnStatus,
  MatchItem,
  MatchStatus,
  MatchSummary,
  ParsedPreferences,
  PipelineStatus,
  PreferencesData,
  ProfileData,
  RefreshResult,
  ResumeScoreData,
  ResumesData,
  ResumeUploadResult,
  RoadmapData,
  RoadmapPlanData,
  RoadmapThreshold,
  SavedResume,
  TailorResult,
} from "@/lib/api-types";
import { DEFAULT_FILTERS, filtersToQuery, type MatchFilters } from "@/lib/match-filters";
import { createLineSplitter } from "@/lib/ndjson";

/** Error carrying the API's { error: { code, message } } payload. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function parseResponse<T>(res: Response): Promise<T> {
  const body = (await res.json().catch(() => null)) as
    | { data?: T; error?: { code?: string; message?: string } }
    | null;
  if (!res.ok || !body || body.data === undefined) {
    throw new ApiError(
      body?.error?.message ?? `Request failed (${res.status})`,
      res.status,
      body?.error?.code ?? "UNKNOWN",
    );
  }
  return body.data;
}

/** Authenticated JSON request against the JobPilot API; returns the `data` payload. */
export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined) headers.set("content-type", "application/json");
  return parseResponse<T>(await fetchWithAuth(path, { ...init, headers }));
}

/**
 * Ask JobPilot: POST the question and read the NDJSON stream, calling `onEvent` for each step and then for the
 * answer or an error. A request refused before the run starts (auth, input, no matches) throws ApiError; a stream
 * that ends without an answer is reported as an error event.
 */
export async function askJobPilot(
  question: string,
  onEvent: (event: AskEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetchWithAuth("/api/ask", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ question }),
    signal,
  });
  if (!res.ok || !res.body) {
    await parseResponse(res);
    throw new ApiError(`Request failed (${res.status})`, res.status, "UNKNOWN");
  }
  let finished = false;
  const handle = (line: string) => {
    let event: AskEvent;
    try {
      event = JSON.parse(line) as AskEvent;
    } catch {
      return;
    }
    if (event.type !== "step") finished = true;
    onEvent(event);
  };
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  const lines = createLineSplitter();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    lines.push(value).forEach(handle);
  }
  lines.flush().forEach(handle);
  if (!finished) {
    onEvent({ type: "error", code: "STREAM_CUT", message: "The answer was cut off before it finished. Try again." });
  }
}

/** Public (unauthenticated) JSON GET. */
export async function publicFetch<T>(path: string): Promise<T> {
  return parseResponse<T>(await fetch(path));
}

export const queryKeys = {
  preferences: ["preferences"] as const,
  profile: ["profile"] as const,
  matches: (filtered: boolean, query = "") => ["matches", { filtered, query }] as const,
  board: ["matches", "board"] as const,
  match: (id: number) => ["match", id] as const,
  summary: ["matches", "summary"] as const,
  pipeline: ["pipeline-status"] as const,
  resumes: ["resumes"] as const,
  tailoring: (matchId: number, resumeId: number) => ["tailoring", matchId, resumeId] as const,
  interview: (matchId: number) => ["interview", matchId] as const,
  learnStatus: ["learn", "status"] as const,
  learnAnalysis: ["learn", "analysis"] as const,
};

function useSignedIn(): boolean {
  const { user } = useAuth();
  return Boolean(user);
}

export function usePreferences() {
  const enabled = useSignedIn();
  return useQuery({
    queryKey: queryKeys.preferences,
    queryFn: () => apiFetch<PreferencesData>("/api/preferences"),
    enabled,
  });
}

export function useProfile() {
  const enabled = useSignedIn();
  return useQuery({
    queryKey: queryKeys.profile,
    queryFn: () => apiFetch<ProfileData>("/api/profile"),
    enabled,
  });
}

export function useMatches(filtered: boolean, filters: MatchFilters = DEFAULT_FILTERS) {
  const enabled = useSignedIn();
  const query = filtersToQuery({ ...filters, q: filters.q.trim() });
  return useQuery({
    queryKey: queryKeys.matches(filtered, query),
    // Filtered-out jobs are grouped client-side, so fetch a larger page for them.
    queryFn: () =>
      apiFetch<MatchItem[]>(`/api/matches?filtered=${filtered ? 1 : 0}&limit=${filtered ? 500 : 250}${query ? `&${query}` : ""}`),
    enabled,
    // Keep showing the current list while a new search loads (no skeleton flash on every keystroke).
    placeholderData: keepPreviousData,
  });
}

export function useBoardMatches() {
  const enabled = useSignedIn();
  return useQuery({
    queryKey: queryKeys.board,
    queryFn: () => apiFetch<MatchItem[]>("/api/matches?status=saved,applied,dismissed&limit=500"),
    enabled,
  });
}

export function useMatchDetail(id: number | null) {
  const enabled = useSignedIn() && id !== null;
  return useQuery({
    queryKey: queryKeys.match(id ?? 0),
    queryFn: () => apiFetch<MatchItem>(`/api/matches/${id}`),
    enabled,
  });
}

export function useMatchSummary() {
  const enabled = useSignedIn();
  return useQuery({
    queryKey: queryKeys.summary,
    queryFn: () => apiFetch<MatchSummary>("/api/matches/summary"),
    enabled,
  });
}

export function usePipelineStatus() {
  return useQuery({
    queryKey: queryKeys.pipeline,
    queryFn: () => publicFetch<PipelineStatus>("/api/pipeline/status"),
    staleTime: 60_000,
  });
}

function useErrorToast() {
  const { toast } = useToast();
  return (title: string) => (err: unknown) =>
    toast({ kind: "error", title, description: err instanceof Error ? err.message : undefined });
}

export function useParsePreferences() {
  const qc = useQueryClient();
  const onError = useErrorToast();
  return useMutation({
    mutationFn: (rawText: string) =>
      apiFetch<PreferencesData>("/api/preferences/parse", {
        method: "POST",
        body: JSON.stringify({ rawText }),
      }),
    onSuccess: (data) => qc.setQueryData(queryKeys.preferences, data),
    onError: onError("Could not parse your preferences"),
  });
}

export function useSavePreferences() {
  const qc = useQueryClient();
  const onError = useErrorToast();
  return useMutation({
    mutationFn: (parsed: ParsedPreferences) =>
      apiFetch<PreferencesData>("/api/preferences", {
        method: "PUT",
        body: JSON.stringify({ parsed }),
      }),
    onSuccess: (data) => qc.setQueryData(queryKeys.preferences, data),
    onError: onError("Could not save preferences"),
  });
}

export function useSaveProfile() {
  const qc = useQueryClient();
  const onError = useErrorToast();
  return useMutation({
    mutationFn: (body: { resumeText?: string; skills?: string[]; extract?: boolean }) =>
      apiFetch<ProfileData>("/api/profile", { method: "PUT", body: JSON.stringify(body) }),
    onSuccess: (data) => qc.setQueryData(queryKeys.profile, data),
    onError: onError("Could not update your profile"),
  });
}

/** Saved resumes (up to 4) with their skills and last score. */
export function useResumes() {
  const enabled = useSignedIn();
  return useQuery({
    queryKey: queryKeys.resumes,
    queryFn: () => apiFetch<ResumesData>("/api/resumes"),
    enabled,
  });
}

function useInvalidateResumes() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: queryKeys.resumes });
    // The active resume's text and selected skills live in the profile too.
    qc.invalidateQueries({ queryKey: queryKeys.profile });
  };
}

/** Upload a resume PDF (multipart) as a new saved resume; the server keeps only the extracted text and skills. */
export function useUploadResume() {
  const invalidate = useInvalidateResumes();
  const onError = useErrorToast();
  return useMutation({
    mutationFn: async (file: File) => {
      const form = new FormData();
      form.set("file", file);
      // No content-type header: the browser sets the multipart boundary.
      return parseResponse<ResumeUploadResult>(await fetchWithAuth("/api/resumes", { method: "POST", body: form }));
    },
    onSuccess: invalidate,
    onError: onError("Could not read the resume"),
  });
}

export function useUpdateResume() {
  const invalidate = useInvalidateResumes();
  const onError = useErrorToast();
  return useMutation({
    mutationFn: ({ id, ...body }: { id: number; name?: string; selectedSkills?: string[]; activate?: true }) =>
      apiFetch<SavedResume>(`/api/resumes/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
    onSuccess: invalidate,
    onError: onError("Could not update the resume"),
  });
}

export function useDeleteResume() {
  const invalidate = useInvalidateResumes();
  const onError = useErrorToast();
  return useMutation({
    mutationFn: (id: number) => apiFetch<{ deleted: boolean }>(`/api/resumes/${id}`, { method: "DELETE" }),
    onSuccess: invalidate,
    onError: onError("Could not delete the resume"),
  });
}

export function useResumeScore() {
  const qc = useQueryClient();
  const onError = useErrorToast();
  return useMutation({
    mutationFn: ({ role, resumeId }: { role: string; resumeId: number }) =>
      apiFetch<ResumeScoreData>("/api/resume/score", { method: "POST", body: JSON.stringify({ role, resumeId }) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.resumes }),
    onError: onError("Could not score the resume"),
  });
}

const RESUME_ROLE_KEY = "jobpilot.resumeRole";

/** Last role the resume was scored against (stored per browser). */
export function readResumeRole(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(RESUME_ROLE_KEY) ?? "";
  } catch {
    return "";
  }
}

export function writeResumeRole(role: string): void {
  try {
    window.localStorage.setItem(RESUME_ROLE_KEY, role);
  } catch {
    // Storage can be unavailable (private mode); the role just isn't remembered.
  }
}

const FILTER_OPTIONS_KEY = "jobpilot.filterOptions";

export interface FilterOptions {
  includeStale: boolean;
  hideRepost: boolean;
}

/** Read the user's "include older postings / hide reposts" choices (stored per browser). */
export function readFilterOptions(): FilterOptions {
  if (typeof window === "undefined") return { includeStale: false, hideRepost: false };
  try {
    const raw = JSON.parse(window.localStorage.getItem(FILTER_OPTIONS_KEY) ?? "{}") as Partial<FilterOptions>;
    return { includeStale: raw.includeStale === true, hideRepost: raw.hideRepost === true };
  } catch {
    return { includeStale: false, hideRepost: false };
  }
}

export function writeFilterOptions(options: FilterOptions): void {
  window.localStorage.setItem(FILTER_OPTIONS_KEY, JSON.stringify(options));
}

export function useRefreshMatches() {
  const qc = useQueryClient();
  const onError = useErrorToast();
  return useMutation({
    mutationFn: () =>
      apiFetch<RefreshResult>("/api/matches/refresh", {
        method: "POST",
        body: JSON.stringify(readFilterOptions()),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["matches"] }),
    onError: onError("Could not refresh matches"),
  });
}

export function useUpdateMatch() {
  const qc = useQueryClient();
  const onError = useErrorToast();
  return useMutation({
    mutationFn: ({
      id,
      ...body
    }: {
      id: number;
      status?: MatchStatus;
      filteredOut?: boolean;
      notes?: string | null;
      /** YYYY-MM-DD, or null to clear. */
      appliedAt?: string | null;
    }) =>
      apiFetch<{ id: number; status: MatchStatus; filteredOut: boolean; notes: string | null; appliedAt: string | null }>(
        `/api/matches/${id}`,
        { method: "PATCH", body: JSON.stringify(body) },
      ),
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: ["matches"] });
      qc.invalidateQueries({ queryKey: queryKeys.match(vars.id) });
      // A save or dismissal is a new choice to learn from.
      if (vars.status !== undefined) qc.invalidateQueries({ queryKey: ["learn"] });
    },
    onError: onError("Could not update this job"),
  });
}

export function useExplainMatch() {
  const qc = useQueryClient();
  const onError = useErrorToast();
  return useMutation({
    mutationFn: (id: number) => apiFetch<ExplainResult>(`/api/matches/${id}/explain`, { method: "POST" }),
    onSuccess: (data, id) => {
      const patch = (m: MatchItem): MatchItem => (m.id === id ? { ...m, explanation: data.explanation } : m);
      qc.setQueriesData<MatchItem[]>({ queryKey: ["matches"] }, (old) => old?.map(patch));
      qc.setQueryData<MatchItem>(queryKeys.match(id), (old) => (old ? patch(old) : old));
    },
    onError: onError("Could not explain this match"),
  });
}

/** The saved tailoring of a resume for a match, or null (never calls the AI). */
export function useTailoring(matchId: number, resumeId: number | null) {
  const enabled = useSignedIn() && resumeId !== null;
  return useQuery({
    queryKey: queryKeys.tailoring(matchId, resumeId ?? 0),
    queryFn: async () =>
      (await apiFetch<{ tailoring: TailorResult | null }>(`/api/matches/${matchId}/tailor?resumeId=${resumeId}`)).tailoring,
    enabled,
  });
}

/** Tailor a resume to a match with AI and fact-check it; errors are shown on the page, not as a toast. */
export function useTailorResume(matchId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (resumeId: number) =>
      (
        await apiFetch<{ tailoring: TailorResult }>(`/api/matches/${matchId}/tailor`, {
          method: "POST",
          body: JSON.stringify({ resumeId }),
        })
      ).tailoring,
    onSuccess: (data, resumeId) => qc.setQueryData(queryKeys.tailoring(matchId, resumeId), data),
  });
}

/** Download everything JobPilot stores for the signed-in user as a JSON file. */
export async function downloadMyData(): Promise<void> {
  const res = await fetchWithAuth("/api/me/export");
  if (!res.ok) {
    await parseResponse<never>(res);
    return;
  }
  const blob = await res.blob();
  const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? "jobpilot-data.json";
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Permanently delete the signed-in user's account and data (the caller signs out afterwards). */
export function useDeleteAccount() {
  const onError = useErrorToast();
  return useMutation({
    mutationFn: () =>
      apiFetch<{ deleted: true }>("/api/me", { method: "DELETE", body: JSON.stringify({ confirm: "DELETE" }) }),
    onError: onError("Could not delete your account"),
  });
}

export interface DigestSettings {
  enabled: boolean;
  email: string | null;
  lastSentAt: string | null;
  /** False until the server has an email provider key; the setting still saves. */
  emailConfigured: boolean;
}

export interface DigestPreview {
  subject: string;
  html: string;
  text: string;
  jobCount: number;
  since: string;
}

const digestKey = ["digest-settings"] as const;

export function useDigestSettings() {
  const enabled = useSignedIn();
  return useQuery({ queryKey: digestKey, queryFn: () => apiFetch<DigestSettings>("/api/me/digest"), enabled });
}

export function useUpdateDigest() {
  const qc = useQueryClient();
  const onError = useErrorToast();
  return useMutation({
    mutationFn: (enabled: boolean) =>
      apiFetch<DigestSettings>("/api/me/digest", { method: "PUT", body: JSON.stringify({ enabled }) }),
    onSuccess: (data) => qc.setQueryData(digestKey, data),
    onError: onError("Could not save the email setting"),
  });
}

/** This week's email for the signed-in user, rendered but not sent. */
export function useDigestPreview(open: boolean) {
  const enabled = useSignedIn() && open;
  return useQuery({
    queryKey: ["digest-preview"],
    queryFn: () => apiFetch<DigestPreview>("/api/me/digest/preview"),
    enabled,
    staleTime: 60_000,
  });
}

/** How many choices the user has made, and their past decisions on suggestions. */
export function useLearnStatus() {
  const enabled = useSignedIn();
  return useQuery({
    queryKey: queryKeys.learnStatus,
    queryFn: () => apiFetch<LearnStatus>("/api/learn"),
    enabled,
  });
}

/**
 * Suggestions from the user's saves and dismissals. Kept until a new choice invalidates it (one AI request per
 * analysis; an unchanged analysis is answered from the server's cache).
 */
export function useLearnAnalysis(ready: boolean) {
  const enabled = useSignedIn() && ready;
  return useQuery({
    queryKey: queryKeys.learnAnalysis,
    queryFn: () => apiFetch<LearnAnalysis>("/api/learn", { method: "POST" }),
    enabled,
    staleTime: Infinity,
    retry: false,
  });
}

/** After a decision: store returned preferences, drop the decided card, reload history, and re-rank if filters changed. */
function useAfterLearnDecision() {
  const qc = useQueryClient();
  const refresh = useRefreshMatches();
  return (data: LearnDecisionResult, change: LearnChange | null) => {
    if (data.preferences) qc.setQueryData(queryKeys.preferences, data.preferences);
    if (change) {
      qc.setQueryData<LearnAnalysis>(queryKeys.learnAnalysis, (old) =>
        old
          ? {
              ...old,
              suggestions: old.suggestions.filter(
                (s) => !(s.change.kind === change.kind && s.change.value.toLowerCase() === change.value.toLowerCase()),
              ),
            }
          : old,
      );
    }
    qc.invalidateQueries({ queryKey: queryKeys.learnStatus });
    if (data.preferences) refresh.mutate();
  };
}

/** Apply a suggestion (changes the preferences) or turn it down ("Not for me"). */
export function useLearnDecision() {
  const after = useAfterLearnDecision();
  const onError = useErrorToast();
  return useMutation({
    mutationFn: (body: LearnChange & { decision: "applied" | "rejected" }) =>
      apiFetch<LearnDecisionResult>("/api/learn/decisions", { method: "POST", body: JSON.stringify(body) }),
    onSuccess: (data, vars) => after(data, { kind: vars.kind, value: vars.value }),
    onError: onError("Could not save your choice"),
  });
}

/** Undo an applied change, or allow a turned-down suggestion again. */
export function useUndoLearnDecision() {
  const after = useAfterLearnDecision();
  const onError = useErrorToast();
  return useMutation({
    mutationFn: (id: number) =>
      apiFetch<LearnDecisionResult>(`/api/learn/decisions/${id}/undo`, { method: "POST" }),
    onSuccess: (data) => after(data, null),
    onError: onError("Could not undo"),
  });
}

/** Skill roadmap counts (plain code, no AI) for the current ranking options. */
export function useRoadmap() {
  const options = readFilterOptions();
  return useQuery({
    queryKey: ["roadmap", options] as const,
    queryFn: () =>
      apiFetch<RoadmapData>(`/api/roadmap?stale=${options.includeStale ? 1 : 0}&repost=${options.hideRepost ? 1 : 0}`),
  });
}

/** Ask the AI for a learning plan for the top skills at a line (1 AI request, cached). */
export function useRoadmapPlan() {
  const onError = useErrorToast();
  return useMutation({
    mutationFn: (threshold: RoadmapThreshold) =>
      apiFetch<RoadmapPlanData>("/api/roadmap/plan", {
        method: "POST",
        body: JSON.stringify({ threshold, ...readFilterOptions() }),
      }),
    onError: onError("Could not make a learning plan"),
  });
}

/** The saved interview prep for a match, or null. Never calls the AI. */
export function useInterviewPrep(matchId: number) {
  const enabled = useSignedIn();
  return useQuery({
    queryKey: queryKeys.interview(matchId),
    queryFn: async () => (await apiFetch<{ prep: InterviewPrep | null }>(`/api/matches/${matchId}/interview`)).prep,
    enabled,
  });
}

/** Make (or make again) the likely questions with AI; errors are shown on the page, not as a toast. */
export function useCreateInterviewPrep(matchId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () =>
      (await apiFetch<{ prep: InterviewPrep }>(`/api/matches/${matchId}/interview`, { method: "POST" })).prep,
    onSuccess: (prep) => qc.setQueryData(queryKeys.interview(matchId), prep),
  });
}

export interface ScoreAnswerInput {
  questionId: string;
  turn: 0 | 1;
  answer: string;
}

/** Score one practice answer with AI; errors are shown next to the answer box. */
export function useScoreAnswer(matchId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: ScoreAnswerInput) =>
      (
        await apiFetch<{ prep: InterviewPrep }>(`/api/matches/${matchId}/interview/answer`, {
          method: "POST",
          body: JSON.stringify(input),
        })
      ).prep,
    onSuccess: (prep) => qc.setQueryData(queryKeys.interview(matchId), prep),
  });
}
