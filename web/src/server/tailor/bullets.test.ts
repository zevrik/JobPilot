import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { bulletRelevance, extractBullets, MAX_TAILOR_BULLETS, selectBullets, type ResumeBullet } from "./bullets";

// The text unpdf produces for web/src/server/resume/__fixtures__/sample-resume.pdf (no bullet symbols survive).
const SAMPLE = `Alex Example
Backend Engineer · alex@example.com · Example City
SUMMARY
Backend engineer with 5 years of experience building APIs and data pipelines in Python.
EXPERIENCE
Senior Backend Engineer, Sample Corp (2022 – present)
Built a FastAPI service on PostgreSQL that handles 1,200 requests per second.
Cut p95 latency by 38% by adding Redis caching and query indexes.
Moved 14 services to Docker and Kubernetes on AWS.
Software Engineer, Demo Labs (2019 – 2022)
Wrote ETL jobs in Python and SQL that load 2 million rows a day.
Added CI with GitHub Actions; test coverage rose from 40% to 85%.
PROJECTS
Open-source job tracker in TypeScript and React.
SKILLS
Python, FastAPI, PostgreSQL, SQL, Redis, Docker, Kubernetes, AWS, TypeScript, React, Git
EDUCATION
B.S. Computer Science, Example University, 2019`;

describe("extractBullets", () => {
  it("finds summary, experience and project bullets with their role, and skips headers, skills and education", () => {
    const bullets = extractBullets(SAMPLE);
    expect(bullets.map((b) => b.text)).toEqual([
      "Backend engineer with 5 years of experience building APIs and data pipelines in Python.",
      "Built a FastAPI service on PostgreSQL that handles 1,200 requests per second.",
      "Cut p95 latency by 38% by adding Redis caching and query indexes.",
      "Moved 14 services to Docker and Kubernetes on AWS.",
      "Wrote ETL jobs in Python and SQL that load 2 million rows a day.",
      "Added CI with GitHub Actions; test coverage rose from 40% to 85%.",
      "Open-source job tracker in TypeScript and React.",
    ]);
    expect(bullets.map((b) => b.id)).toEqual(["b1", "b2", "b3", "b4", "b5", "b6", "b7"]);
    expect(bullets[0]).toMatchObject({ section: "summary", context: null });
    expect(bullets[1]).toMatchObject({ section: "experience", context: "Senior Backend Engineer, Sample Corp (2022 – present)" });
    expect(bullets[4].context).toBe("Software Engineer, Demo Labs (2019 – 2022)");
    expect(bullets[6]).toMatchObject({ section: "projects", context: null });
  });

  it("strips bullet symbols and re-joins lines a PDF wrapped", () => {
    const text = [
      "Experience:",
      "Acme Inc | Backend Developer | 2021 - 2023",
      "• Designed REST endpoints for the billing system used by",
      "  thousands of merchants every day.",
      "- Reduced build times by 30% with caching",
      "1. Wrote docs for the public API and onboarding guides",
    ].join("\n");
    expect(extractBullets(text).map((b) => b.text)).toEqual([
      "Designed REST endpoints for the billing system used by thousands of merchants every day.",
      "Reduced build times by 30% with caching",
      "Wrote docs for the public API and onboarding guides",
    ]);
    expect(extractBullets(text)[0].context).toBe("Acme Inc | Backend Developer | 2021 - 2023");
  });

  it("uses every sentence when the resume has no section headings", () => {
    const text = `Jordan Placeholder
I am a hard working person who has done some programming at a few jobs. I like learning new things and
working with people on interesting problems.
Call me on +1 (555) 123-4567 any time please.`;
    expect(extractBullets(text).map((b) => b.text)).toEqual([
      "I am a hard working person who has done some programming at a few jobs.",
      "I like learning new things and working with people on interesting problems.",
    ]);
  });

  it("splits long paragraphs into sentences and drops fragments under 5 words", () => {
    const long = Array.from({ length: 3 }, (_, i) => `Sentence number ${i} talks about shipping features for customers every single week.`).join(" ");
    const bullets = extractBullets(`SUMMARY\n${long}\nShort line here.`);
    expect(bullets).toHaveLength(3);
    expect(bullets.every((b) => b.section === "summary")).toBe(true);
  });

  it("does not split after abbreviations such as e.g.", () => {
    const text =
      "SUMMARY\nEngineer who likes typed languages, e.g. TypeScript and Rust, and fast feedback loops in large teams. Built tooling used by over forty engineers across three offices every day.";
    expect(extractBullets(text).map((b) => b.text)).toEqual([
      "Engineer who likes typed languages, e.g. TypeScript and Rust, and fast feedback loops in large teams.",
      "Built tooling used by over forty engineers across three offices every day.",
    ]);
  });

  it("returns nothing for empty text", () => {
    expect(extractBullets("")).toEqual([]);
  });
});

describe("selectBullets", () => {
  const job = { title: "Senior Backend Engineer", skills: ["Python", "PostgreSQL", "Kafka"], description: "Python APIs on PostgreSQL" };

  it("keeps everything when there are few bullets", () => {
    const bullets = extractBullets(SAMPLE);
    expect(selectBullets(bullets, job)).toEqual(bullets);
  });

  it("keeps the most relevant bullets, in document order", () => {
    const filler: ResumeBullet[] = Array.from({ length: MAX_TAILOR_BULLETS + 3 }, (_, i) => ({
      id: `f${i}`,
      section: "experience",
      context: null,
      text: `Organized the office party and team lunches number ${i}`,
    }));
    const relevant: ResumeBullet = { id: "r1", section: "experience", context: null, text: "Built Python services on PostgreSQL for the backend" };
    const picked = selectBullets([...filler, relevant], job);
    expect(picked).toHaveLength(MAX_TAILOR_BULLETS);
    expect(picked.map((b) => b.id)).toContain("r1");
    expect(picked[picked.length - 1].id).toBe("r1");
  });

  it("scores shared skills above role words above other words", () => {
    const b = (text: string): ResumeBullet => ({ id: "x", section: "experience", context: null, text });
    expect(bulletRelevance(b("Wrote Python and PostgreSQL code"), job)).toBeGreaterThan(bulletRelevance(b("Backend engineer on the payments team"), job));
    expect(bulletRelevance(b("Backend engineer on the payments team"), job)).toBeGreaterThan(bulletRelevance(b("Planned the offsite for everyone"), job));
  });
});
