import { describe, expect, it } from "vitest";

import {
  countQuantifiedResults,
  detectSections,
  findRoleTerms,
  MAX_DEMANDED_SKILLS,
  MAX_JOBS_PER_COMPANY,
  MAX_JOBS_TO_APPLY,
  pickJobsToApply,
  roleTerms,
  scoreResume,
  scoreStructure,
  selectRolePostings,
  skillDemand,
  tokenizeWords,
  type RolePosting,
} from "@/server/ranking/resume-score";

let nextId = 1;
function posting(title: string, skills: string[], extra: Partial<RolePosting> = {}): RolePosting {
  const id = nextId++;
  return {
    id,
    title,
    company: `Company ${id}`,
    location: "Remote",
    isRemote: true,
    applyUrl: `https://example.com/jobs/${id}`,
    postedAt: new Date("2026-12-01T00:00:00Z"),
    skills,
    qualityScore: 100,
    ...extra,
  };
}

const RESUME = [
  "Alex Example",
  "Backend Engineer",
  "SUMMARY",
  "Backend engineer building APIs in Python.",
  "EXPERIENCE",
  "Cut p95 latency by 38% with Redis caching.",
  "Handled 1,200 requests per second on PostgreSQL.",
  "Moved 14 services to Docker.",
  "Skills:",
  "Python, PostgreSQL, Docker",
  "Education",
  "B.S. Computer Science",
].join("\n");

describe("tokenizeWords and roleTerms", () => {
  it("keeps tech tokens and strips punctuation", () => {
    expect(tokenizeWords("Sr. Node.js / C++ & C# Engineer, (Remote)")).toEqual(["sr", "node.js", "c++", "c#", "engineer", "remote"]);
  });

  it("drops stop words, and seniority words for the core terms", () => {
    expect(roleTerms("Senior Backend Engineer")).toEqual({ all: ["senior", "backend", "engineer"], core: ["backend", "engineer"] });
    expect(roleTerms("Head of Data")).toEqual({ all: ["head", "data"], core: ["data"] });
  });

  it("falls back to all terms when the role is only seniority words", () => {
    expect(roleTerms("Senior Lead")).toEqual({ all: ["senior", "lead"], core: ["senior", "lead"] });
    expect(roleTerms(" & / ")).toEqual({ all: [], core: [] });
  });
});

describe("selectRolePostings", () => {
  const backend = Array.from({ length: 6 }, () => posting("Backend Engineer", ["Python"]));
  const senior = [posting("Senior Backend Engineer", ["Go"]), posting("Sr Backend Engineer II", ["Go"])];
  const other = [posting("Frontend Engineer", ["React"]), posting("Backend-ish Developer", ["Java"])];

  it("matches whole title words, case-insensitively", () => {
    const res = selectRolePostings([...backend, ...senior, ...other], "backend engineer");
    expect(res.postings).toHaveLength(8);
    expect(res.broadened).toBe(false);
  });

  it("drops seniority words when the exact role finds too few postings", () => {
    const res = selectRolePostings([...backend, ...senior], "Staff Backend Engineer");
    expect(res.broadened).toBe(true);
    expect(res.postings).toHaveLength(8);
  });

  it("keeps the exact match when it already has enough postings", () => {
    const many = Array.from({ length: 5 }, () => posting("Senior Backend Engineer", ["Go"]));
    const res = selectRolePostings([...many, ...backend], "Senior Backend Engineer");
    expect(res).toMatchObject({ broadened: false });
    expect(res.postings).toHaveLength(5);
  });

  it("does not report broadening when it finds nothing new", () => {
    expect(selectRolePostings(other, "Staff Platform Engineer")).toEqual({ postings: [], broadened: false });
    expect(selectRolePostings(backend, "&")).toEqual({ postings: [], broadened: false });
  });
});

describe("detectSections, quantified results and structure", () => {
  it("finds common headings in any case, with or without a colon", () => {
    expect(detectSections(RESUME)).toEqual({ experience: true, education: true, skills: true, projectsOrSummary: true });
    expect(
      detectSections("Professional Experience\nTechnical Skills & Tools\nSelected Projects\nAcademic Background"),
    ).toEqual({ experience: true, education: true, skills: true, projectsOrSummary: true });
  });

  it("ignores long lines that merely contain a heading word", () => {
    expect(detectSections("I have experience with education software and many skills in projects")).toEqual({
      experience: false,
      education: false,
      skills: false,
      projectsOrSummary: false,
    });
  });

  it("counts measurable results", () => {
    expect(countQuantifiedResults(RESUME)).toBe(3);
    expect(countQuantifiedResults("Saved $2M and grew revenue 3x for 40k users")).toBe(3);
    expect(countQuantifiedResults("Worked on things in 2021")).toBe(0);
  });

  it("scores structure out of 15", () => {
    const all = { experience: true, education: true, skills: true, projectsOrSummary: true };
    expect(scoreStructure(all, 3)).toBe(15);
    expect(scoreStructure(all, 1)).toBe(13.5);
    expect(scoreStructure({ experience: false, education: false, skills: false, projectsOrSummary: false }, 0)).toBe(0);
  });
});

describe("findRoleTerms", () => {
  it("accepts longer forms of a word but not unrelated prefixes", () => {
    expect(findRoleTerms("Engineering lead for data platforms", ["engineer", "data", "ml"])).toEqual({
      found: ["engineer", "data"],
      missing: ["ml"],
    });
    expect(findRoleTerms("mlops", ["ml"])).toEqual({ found: [], missing: ["ml"] });
  });
});

describe("skillDemand", () => {
  it("ranks skills by how many postings list them and marks the ones on the resume", () => {
    const postings = [
      posting("Backend Engineer", ["Python", "PostgreSQL", "Python"]),
      posting("Backend Engineer", ["Python", "Kafka"]),
      posting("Backend Engineer", ["Python", "PostgreSQL"]),
      posting("Backend Engineer", ["Go"]),
    ];
    expect(skillDemand(postings, ["python"])).toEqual([
      { skill: "Python", postings: 3, share: 0.75, hasSkill: true },
      { skill: "PostgreSQL", postings: 2, share: 0.5, hasSkill: false },
    ]);
  });

  it("keeps at most MAX_DEMANDED_SKILLS skills", () => {
    const skills = Array.from({ length: 20 }, (_, i) => `S${String(i).padStart(2, "0")}`);
    const postings = Array.from({ length: 4 }, () => posting("Backend Engineer", skills));
    expect(skillDemand(postings, [])).toHaveLength(MAX_DEMANDED_SKILLS);
  });
});

describe("pickJobsToApply", () => {
  it("prefers more matched skills and fewer gaps, then quality, then recency", () => {
    const a = posting("Backend Engineer", ["Python", "PostgreSQL", "Docker"]); // 3 - 0
    const b = posting("Backend Engineer", ["Python", "PostgreSQL", "Docker", "Kafka", "Scala", "Spark", "Flink"]); // 3 - 2
    const c = posting("Backend Engineer", ["Python", "Docker"], { qualityScore: 70 }); // 2 - 0, low quality
    const d = posting("Backend Engineer", ["Python", "Docker"], { postedAt: null }); // 2 - 0
    const e = posting("Backend Engineer", ["Python", "Docker"]); // 2 - 0, newest
    const none = posting("Backend Engineer", ["Rust"]);
    const empty = posting("Backend Engineer", []);
    const res = pickJobsToApply([none, empty, d, c, b, a, e], ["Python", "PostgreSQL", "Docker"]);
    expect(res.map((j) => j.id)).toEqual([a.id, e.id, d.id, c.id, b.id]);
    expect(res[0]).toMatchObject({ matched: ["Python", "PostgreSQL", "Docker"], missing: [], postedAt: "2026-12-01T00:00:00.000Z" });
    expect(res.find((j) => j.id === d.id)?.postedAt).toBeNull();
  });

  it("shows the same title at the same company once, counting the other locations", () => {
    const us = posting("Software Engineer II, Backend", ["Python", "AWS"], { company: "Affirm", location: "Remote US" });
    const ca = posting("software engineer ii, backend ", ["Python", "AWS"], { company: "affirm", location: "Remote Canada" });
    const uk = posting("Software Engineer II, Backend", ["Python"], { company: "Affirm", location: "Remote UK" });
    const other = posting("Software Engineer II, Backend", ["Python"], { company: "Vercel" });
    const res = pickJobsToApply([uk, other, ca, us], ["Python", "AWS"]);
    expect(res.map((j) => [j.id, j.otherLocations])).toEqual([
      [us.id, 2],
      [other.id, 0],
    ]);
  });

  it("keeps at most MAX_JOBS_PER_COMPANY jobs per company", () => {
    const affirm = ["A", "B", "C"].map((t) => posting(`Backend Engineer ${t}`, ["Python"], { company: "Affirm" }));
    const other = posting("Backend Engineer", ["Python"], { company: "GitLab" });
    const res = pickJobsToApply([...affirm, other], ["Python"]);
    expect(res.map((j) => j.company)).toEqual(["Affirm", "Affirm", "GitLab"]);
    expect(MAX_JOBS_PER_COMPANY).toBe(2);
  });

  it("returns at most MAX_JOBS_TO_APPLY jobs, breaking full ties by id", () => {
    const postings = Array.from({ length: 15 }, () => posting("Backend Engineer", ["Python"]));
    const res = pickJobsToApply([...postings].reverse(), ["Python"]);
    expect(res).toHaveLength(MAX_JOBS_TO_APPLY);
    expect(res.map((j) => j.id)).toEqual(postings.slice(0, 10).map((p) => p.id));
  });
});

describe("scoreResume", () => {
  const postings = [
    ...Array.from({ length: 4 }, () => posting("Backend Engineer", ["Python", "PostgreSQL", "Kafka"])),
    ...Array.from({ length: 4 }, () => posting("Senior Backend Engineer", ["Python", "Docker"])),
    posting("Frontend Engineer", ["React"]),
  ];

  it("combines skill coverage (70), role wording (15) and structure (15)", () => {
    const res = scoreResume({ role: "  Backend Engineer ", resumeText: RESUME, resumeSkills: ["Python", "PostgreSQL", "Docker"], postings });
    expect(res.role).toBe("Backend Engineer");
    expect(res.postingsAnalyzed).toBe(8);
    // Demand: Python 8/8, PostgreSQL 4/8, Kafka 4/8, Docker 4/8 -> covered 2.0 of 2.5 -> 56 of 70.
    expect(res.demand.map((d) => [d.skill, d.share, d.hasSkill])).toEqual([
      ["Python", 1, true],
      ["Docker", 0.5, true],
      ["Kafka", 0.5, false],
      ["PostgreSQL", 0.5, true],
    ]);
    expect(res.breakdown).toEqual({ skills: 56, roleWording: 15, structure: 15 });
    expect(res.score).toBe(86);
    expect(res.roleTermsFound).toEqual(["backend", "engineer"]);
    expect(res.jobsToApply[0].missing).toEqual([]);
  });

  it("returns no score (but still the checks) when too few postings match", () => {
    const res = scoreResume({ role: "Frontend Engineer", resumeText: "Frontend work", resumeSkills: ["React"], postings });
    expect(res.score).toBeNull();
    expect(res.breakdown.skills).toBeNull();
    expect(res.demand).toEqual([]);
    expect(res.postingsAnalyzed).toBe(1);
    expect(res.roleTermsMissing).toEqual(["engineer"]);
    expect(res.breakdown.roleWording).toBe(7.5);
    expect(res.jobsToApply).toHaveLength(1);
  });

  it("gives no skill score when matching postings list no skills", () => {
    const bare = Array.from({ length: 6 }, () => posting("Data Engineer", []));
    const res = scoreResume({ role: "Data Engineer", resumeText: "", resumeSkills: [], postings: bare });
    expect(res.score).toBeNull();
    expect(res.breakdown).toEqual({ skills: null, roleWording: 0, structure: 0 });
  });

  it("scores 0 role wording for a role with no usable words", () => {
    expect(scoreResume({ role: "&", resumeText: RESUME, resumeSkills: [], postings }).breakdown.roleWording).toBe(0);
  });
});
