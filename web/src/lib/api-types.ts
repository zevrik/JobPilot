/** Client-side shapes of the JobPilot JSON API (mirrors the route handlers under src/app/api). */

export type WorkMode = "remote" | "hybrid" | "onsite" | "any";
export type MatchStatus = "new" | "saved" | "dismissed" | "applied";

export interface ParsedPreferences {
  roles: string[];
  seniority: string[];
  work_mode: WorkMode;
  locations: string[];
  must_have_skills: string[];
  nice_to_have_skills: string[];
  excluded_industries: string[];
  excluded_companies: string[];
  /** Words that hide a job when its title or description mentions them. */
  excluded_terms: string[];
  min_salary: number | null;
  employment_types: string[];
}

export interface PreferencesData {
  rawText: string;
  parsed: ParsedPreferences;
  version: number;
  updatedAt: string | null;
  cacheHit?: boolean;
}

export interface ProfileData {
  resumeText: string;
  skills: string[];
  other?: string[];
  updatedAt: string | null;
}

export interface SavedResume {
  id: number;
  name: string;
  chars: number;
  extractedSkills: string[];
  selectedSkills: string[];
  /** The resume whose selected skills ranking uses. */
  active: boolean;
  createdAt: string;
  scoreRole: string | null;
  scoredAt: string | null;
  lastScore: ResumeScoreData | null;
}

export interface ResumesData {
  resumes: SavedResume[];
  limit: number;
}

export interface ResumeUploadResult {
  resume: SavedResume;
  pages: number;
  other: string[];
  notice: string | null;
}

export interface ResumeSkillDemand {
  skill: string;
  postings: number;
  share: number;
  hasSkill: boolean;
}

export interface ResumeJobToApply {
  id: number;
  title: string;
  company: string;
  location: string | null;
  isRemote: boolean;
  applyUrl: string;
  postedAt: string | null;
  matched: string[];
  missing: string[];
  otherLocations: number;
}

export interface ResumeScoreData {
  role: string;
  score: number | null;
  breakdown: { skills: number | null; roleWording: number; structure: number };
  postingsAnalyzed: number;
  broadened: boolean;
  demand: ResumeSkillDemand[];
  sections: { experience: boolean; education: boolean; skills: boolean; projectsOrSummary: boolean };
  quantifiedResults: number;
  roleTermsFound: string[];
  roleTermsMissing: string[];
  jobsToApply: ResumeJobToApply[];
  tips: { title: string; detail: string }[];
  tipsSource: "ai" | "rules";
  cacheHit: boolean;
  notice: string | null;
}

export interface SkillGap {
  skill: string;
  importance: "high" | "medium" | "low";
  suggestion: string;
}

export interface Explanation {
  summary: string;
  why_fit: string[];
  gaps: SkillGap[];
}

export interface JobFlag {
  flag_type: string;
  reason: string;
}

export interface ScoreBreakdown {
  skill_overlap: number;
  role_match: number;
  work_mode_location: number;
  freshness: number;
  quality: number;
}

export interface MatchJob {
  title: string;
  company: string;
  location: string | null;
  isRemote: boolean;
  employmentType: string | null;
  seniority: string | null;
  salaryMin: number | null;
  salaryMax: number | null;
  currency: string | null;
  skills: string[];
  applyUrl: string;
  postedAt: string | null;
  qualityScore: number;
  flags: JobFlag[];
  descriptionText?: string;
  /** What the posting decoder found (list view), or null when the job has not been decoded yet. */
  decoded?: DecodedSummary | null;
  /** The full decoding with quotes (job detail only). */
  decoding?: JobDecoding | null;
}

export type SignalTone = "caution" | "plus" | "info";

export interface DecodedSignal {
  kind: string;
  label: string;
  /** caution: often a drawback (on-call, no sponsorship); plus: often a benefit; info: neither. */
  tone: SignalTone;
}

export interface SalaryRange {
  min: number;
  max: number | null;
  currency: string;
  period: "year" | "month" | "hour";
}

export interface SalaryEstimate {
  low: number;
  high: number;
  currency: string;
  /** How many similar postings that state a salary it comes from. */
  n: number;
}

export interface DecodedSummary {
  signals: DecodedSignal[];
  /** The salary the posting states in its text, checked against the quote. */
  statedSalary: SalaryRange | null;
  /** For postings with no salary: the median yearly range of similar postings that state one. */
  estimate: SalaryEstimate | null;
}

export interface DecodedLine {
  item: string;
  /** The words in the posting it comes from. */
  quote: string;
}

export interface JobDecoding {
  mustHave: DecodedLine[];
  niceToHave: DecodedLine[];
  signals: (DecodedSignal & { quote: string })[];
  statedSalary: (SalaryRange & { quote: string }) | null;
  estimate: (SalaryEstimate & { basis: string }) | null;
  /** AI lines removed because their quote or numbers were not in the posting. */
  dropped: number;
  model: string;
  decodedAt: string;
}

export interface MatchItem {
  id: number;
  jobId: number;
  score: number;
  scoreBreakdown: Partial<ScoreBreakdown>;
  /** 0-100: how close the job is in meaning to your profile (AI embeddings), or null when not available. Not used for ranking. */
  meaningScore: number | null;
  explanation: Explanation | null;
  status: MatchStatus;
  filteredOut: boolean;
  filterReason: string | null;
  filterOverride: boolean;
  /** ISO time the user applied (set when moved to Applied, editable), or null. */
  appliedAt: string | null;
  /** The user's private notes on this job (max 2,000 characters), or null. */
  notes: string | null;
  job: MatchJob;
}

export interface MatchSummary {
  visible: number;
  filtered: number;
  saved: number;
  applied: number;
  dismissed: number;
  lastRefreshedAt: string | null;
  filteredByReason: { reason: string; count: number }[];
}

export interface RefreshResult {
  candidates: number;
  matched: number;
  filteredOut: number;
  inserted: number;
  pruned: number;
  explainedTop: number;
  budgetNotice: string | null;
}

export interface ExplainResult {
  explanation: Explanation;
  fallback: boolean;
  cacheHit: boolean;
  notice?: string | null;
}

export interface PipelineRun {
  id: number;
  startedAt: string;
  finishedAt: string | null;
  status: string;
  trigger: string;
  stats: Record<string, unknown>;
}

export interface PipelineStatus {
  latestRun: PipelineRun | null;
  recentRuns: PipelineRun[];
  counts: { activeJobs: number; distinctCompanies: number; distinctSources: number };
  llm: { cacheHitRate: number; totalEvents: number; liveCallsToday: number; dailyBudget: number };
}

export const EMPTY_PREFERENCES: ParsedPreferences = {
  roles: [],
  seniority: [],
  work_mode: "any",
  locations: [],
  must_have_skills: [],
  nice_to_have_skills: [],
  excluded_industries: [],
  excluded_companies: [],
  excluded_terms: [],
  min_salary: null,
  employment_types: [],
};

export type TailorIssueKind = "number" | "name" | "skill" | "leadership" | "ai";
export type TailorStatus = "verified" | "check" | "unsupported";

/** One claim in a rewritten bullet that the original bullet does not make. */
export interface TailorIssue {
  phrase: string;
  kind: TailorIssueKind;
  /** elsewhere: stated somewhere else in the resume (check it applies); nowhere: not in the resume at all. */
  where: "elsewhere" | "nowhere";
  source: "rules" | "ai";
}

export interface TailoredBullet {
  id: string;
  section: "summary" | "experience" | "projects" | "other";
  /** The role or project line the bullet sits under. */
  context: string | null;
  original: string;
  rewritten: string;
  changed: boolean;
  jobKeywords: string[];
  status: TailorStatus;
  issues: TailorIssue[];
}

export interface TailorResult {
  matchId: number;
  resumeId: number;
  resumeName: string;
  job: { title: string; company: string };
  bullets: TailoredBullet[];
  /** Bullets found in the resume (the most relevant ones, at most 10, are tailored). */
  bulletsFound: number;
  stats: { verified: number; check: number; unsupported: number; unchanged: number };
  models: { tailor: string; verify: string | null };
  verifySkipped: boolean;
  notice: string | null;
  createdAt: string;
}

// Ask JobPilot: an agent that answers a question about the user's matches with tools and shows every step.

export type AgentToolName = "search_jobs" | "explain_match" | "compare_jobs";
export type AgentSort = "score" | "newest" | "salary";

/** Search filters a step used, defaults filled in. */
export interface AgentSearchArgs {
  keywords: string;
  remoteOnly: boolean;
  minSalary: number | null;
  currency: string | null;
  statuses: MatchStatus[];
  minScore: number;
  sort: AgentSort;
  includeFilteredOut: boolean;
  limit: number;
}

/** A job a tool returned; `id` is the match id the agent cites as [#id]. */
export interface AgentJob {
  id: number;
  title: string;
  company: string;
  location: string | null;
  isRemote: boolean;
  salaryMin: number | null;
  salaryMax: number | null;
  currency: string | null;
  score: number;
  status: MatchStatus;
  postedAt: string | null;
  skills: string[];
  /** Job skills the user has (resume skills and preferred skills). */
  yourSkills: string[];
  /** Why the user's filters hide it, or null when it is visible. */
  hiddenReason: string | null;
}

export interface AgentStep {
  /** 1-based. */
  index: number;
  tool: AgentToolName;
  /** The model's one-line reason for this step. */
  thought: string;
  search: AgentSearchArgs | null;
  /** explain_match: one id; compare_jobs: the ids asked for. */
  matchIds: number[];
  summary: string;
  jobs: AgentJob[];
  /** A tool error the model was shown (bad id, repeated call...). */
  error: string | null;
  /** The exact JSON the model received from the tool. */
  raw: string;
  ms: number;
  /** The model's decision came from the cache (no AI call). */
  cacheHit: boolean;
}

export interface AgentPick {
  job: AgentJob;
  reason: string;
}

export interface AgentGrounding {
  /** Different jobs the answer cited (picks and [#id] references). */
  cited: number;
  /** Cited jobs a tool returned in this run. */
  verified: number;
  /** Cited ids no tool returned: removed from the answer. */
  removed: number[];
}

export type AgentStopReason = "answered" | "ai_limit" | "ai_error";

export interface AgentRun {
  answer: { summary: string; picks: AgentPick[] };
  grounding: AgentGrounding;
  stopReason: AgentStopReason;
  notice: string | null;
  usage: { aiSteps: number; cacheHits: number; simulated: boolean; ms: number };
}

/** One line of the POST /api/ask stream (NDJSON). */
export type AskEvent =
  | { type: "step"; step: AgentStep }
  | { type: "done"; run: AgentRun }
  | { type: "error"; code: string; message: string };

/** A preference change JobPilot can suggest from your saves and dismissals. */
export type LearnChangeKind =
  | "avoid_term"
  | "exclude_industry"
  | "exclude_company"
  | "add_role"
  | "add_skill"
  | "set_work_mode";

export interface LearnChange {
  kind: LearnChangeKind;
  value: string;
}

export interface LearnEvidenceCounts {
  /** Saved or applied jobs: how many the change matches, of how many. */
  liked: { hits: number; total: number };
  /** Dismissed jobs: how many the change matches, of how many. */
  passed: { hits: number; total: number };
}

export interface LearnSuggestion {
  change: LearnChange;
  insight: string;
  evidence: LearnEvidenceCounts;
  /** Current matches the change would hide (exclusions) or boost (role, skill). */
  impact: number;
  jobs: { matchId: number; title: string; company: string; liked: boolean }[];
}

export interface LearnAnalysis {
  choices: { liked: number; passed: number };
  signalsFound: number;
  suggestions: LearnSuggestion[];
  source: "ai" | "rules" | "none";
  simulated: boolean;
  notice: string | null;
}

export interface LearnDecision {
  id: number;
  kind: LearnChangeKind;
  value: string;
  decision: "applied" | "rejected" | "undone";
  decidedAt: string;
  evidence: LearnEvidenceCounts | null;
}

export interface LearnStatus {
  choices: { liked: number; passed: number };
  minChoices: number;
  history: LearnDecision[];
}

export interface LearnDecisionResult {
  /** The saved preferences, when the decision changed them. */
  preferences: PreferencesData | null;
  decision: LearnDecision | null;
}

/** Fit-score lines the skill roadmap counts against. */
export type RoadmapThreshold = 60 | 70 | 80;

export interface RoadmapSkill {
  skill: string;
  /** Counted jobs that list the skill. */
  jobsAsking: number;
  /** Per line: jobs that would rise to it (up) and jobs that would fall below it (down) with this skill added. */
  impact: Record<RoadmapThreshold, { up: number; down: number }>;
}

export interface RoadmapData {
  /** The candidate jobs counted: they pass your hard filters and are not dismissed. */
  jobsConsidered: number;
  aboveNow: Record<RoadmapThreshold, number>;
  skills: RoadmapSkill[];
  hasProfile: boolean;
  /** Skills on the profile (user skills, must-haves and nice-to-haves, without repeats). */
  userSkillCount: number;
}

export interface RoadmapPlanItem {
  skill: string;
  why: string | null;
  steps: string[];
  project: string | null;
  up: number;
  down: number;
  jobsAsking: number;
}

export interface RoadmapPlanData {
  threshold: RoadmapThreshold;
  plans: RoadmapPlanItem[];
  /** Plan fields removed because they stated a job count. */
  removed: number;
  simulated: boolean;
  notice: string | null;
}

export type InterviewTopicKind = "gap" | "strength" | "requirement" | "role";

/** A topic code listed for the interview: a skill gap, another must-have, a strength, or the role itself. */
export interface InterviewTopic {
  id: string;
  kind: InterviewTopicKind;
  label: string;
  /** The posting's words for it, when the decoder found them. */
  quote: string | null;
}

export interface InterviewQuestion {
  id: string;
  topicId: string;
  question: string;
  why: string | null;
  tip: string | null;
}

/** One scored practice answer. The total is added up by code; feedback quotes were checked against the answer. */
export interface InterviewTurn {
  question: string;
  answer: string;
  scores: { relevance: number; specifics: number; structure: number };
  total: number;
  feedback: { kind: "strength" | "improve"; quote: string; comment: string }[];
  /** Feedback removed because its quote was not in the answer. */
  removed: number;
  followUp: string | null;
  simulated: boolean;
  scoredAt: string;
}

export interface InterviewPrep {
  matchId: number;
  job: { title: string; company: string };
  topics: InterviewTopic[];
  questions: InterviewQuestion[];
  /** Turns by question id: the answer to the question, then the answer to its follow-up. */
  answers: Record<string, InterviewTurn[]>;
  removed: number;
  simulated: boolean;
  createdAt: string;
  updatedAt: string;
}
