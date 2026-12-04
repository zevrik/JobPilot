import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { bulletStatus, mergeAiFindings, numberValues, ruleCheck, type FactIssue } from "./fact-check";

const RESUME = `SUMMARY
Backend engineer with 5 years of experience building APIs and data pipelines in Python.
EXPERIENCE
Senior Backend Engineer, Sample Corp (2022 – present)
Built a FastAPI service on PostgreSQL that handles 1,200 requests per second.
Cut p95 latency by 38% by adding Redis caching and query indexes.
Moved 14 services to Docker and Kubernetes on AWS.
SKILLS
Python, FastAPI, PostgreSQL, SQL, Redis, Docker, Kubernetes, AWS, TypeScript, React, Git`;

const ORIGINAL = "Built a FastAPI service on PostgreSQL that handles 1,200 requests per second.";
const check = (rewritten: string, original = ORIGINAL) => ruleCheck(original, rewritten, RESUME);
const phrases = (issues: FactIssue[]) => issues.map((i) => `${i.kind}:${i.phrase}:${i.where}`);

describe("numberValues", () => {
  it("reads digits, separators, units and number words", () => {
    expect(numberValues("1,200 rps, 1.2k users, 38%, $2M, 2 million rows, five years").map((n) => n.value)).toEqual([
      1200, 1200, 38, 2_000_000, 2_000_000, 5,
    ]);
  });

  it("ignores digits glued to letters (names such as p95 or EC2) and ordinals", () => {
    expect(numberValues("p95 on EC2 for the 2nd time")).toEqual([]);
  });
});

describe("ruleCheck", () => {
  it("passes a faithful rewrite that reorders and rewords", () => {
    expect(check("Developed a FastAPI service on PostgreSQL handling 1,200 requests per second.")).toEqual([]);
  });

  it("treats 1.2k as the same number as 1,200", () => {
    expect(check("Developed a FastAPI service on PostgreSQL serving 1.2k requests per second.")).toEqual([]);
  });

  it("flags a new number: elsewhere in the resume vs nowhere", () => {
    expect(phrases(check("Built a FastAPI service on PostgreSQL that handles 1,200 requests per second, cutting latency 38%."))).toEqual([
      "number:38%:elsewhere",
    ]);
    expect(phrases(check("Built a FastAPI service on PostgreSQL that handles 5,000 requests per second."))).toEqual([
      "number:5,000:nowhere",
    ]);
  });

  it("flags tools: in the resume but not this bullet (amber) or nowhere (red), merging adjacent names", () => {
    expect(phrases(check("Built a FastAPI service on PostgreSQL and Redis that handles 1,200 requests per second."))).toEqual([
      "skill:Redis:elsewhere",
    ]);
    expect(phrases(check("Built a FastAPI service on PostgreSQL and Google Cloud Run that handles 1,200 requests per second."))).toEqual([
      "name:Google Cloud Run:nowhere",
    ]);
    expect(phrases(check("Built a FastAPI service on PostgreSQL for Stripe that handles 1,200 requests per second."))).toEqual([
      "name:Stripe:nowhere",
    ]);
  });

  it("accepts true skill synonyms and broader words for the same skill", () => {
    const original = "Moved 14 services to Docker and Kubernetes on AWS.";
    expect(check("Migrated 14 services to Docker and k8s on AWS.", original)).toEqual([]);
    expect(check("Migrated 14 services to containers and Kubernetes on Amazon Web Services.", original)).toEqual([]);
  });

  it("does not let a broad word prove a specific tool", () => {
    expect(phrases(check("Migrated 14 services to Docker on AWS.", "Moved 14 services to containers on AWS."))).toEqual([
      "skill:Docker:elsewhere",
    ]);
    expect(phrases(check("Set up GitHub Actions for the billing service.", "Set up CI/CD for the billing service."))).toEqual([
      "skill:GitHub Actions:nowhere",
    ]);
  });

  it("flags lower-case skill names as written", () => {
    expect(phrases(check("Built a FastAPI service on PostgreSQL with kafka handling 1,200 requests per second."))).toEqual([
      "skill:kafka:nowhere",
    ]);
  });

  it("lists issues in the order they appear and once each", () => {
    expect(
      phrases(check("Led the move to Kafka; the FastAPI service on PostgreSQL now handles 5,000 requests per second on Kafka.")),
    ).toEqual(["leadership:Led:nowhere", "skill:Kafka:nowhere", "number:5,000:nowhere"]);
  });

  it("flags leadership and seniority claims", () => {
    expect(phrases(check("Led a team building a FastAPI service on PostgreSQL that handles 1,200 requests per second."))).toEqual([
      "leadership:Led:nowhere",
    ]);
    // "Senior" is in the resume (job title), but not in this bullet.
    expect(phrases(check("Built, as a senior engineer, a FastAPI service on PostgreSQL that handles 1,200 requests per second."))).toEqual([
      "leadership:senior:elsewhere",
    ]);
  });

  it("does not flag ordinary words at the start of a sentence", () => {
    expect(check("Delivered a FastAPI service on PostgreSQL. Handles 1,200 requests per second.")).toEqual([]);
  });

  it("accepts plurals and acronyms already in the bullet", () => {
    expect(check("Built REST APIs.", "Built a REST API for billing.")).toEqual([]);
  });
});

describe("mergeAiFindings / bulletStatus", () => {
  const rule: FactIssue = { phrase: "Redis", kind: "name", where: "elsewhere", source: "rules" };

  it("adds AI-only findings and skips overlaps, quotes, tiny phrases and words from the original bullet", () => {
    const merged = mergeAiFindings(
      [rule],
      { unsupported: ["improving reliability", "Redis caching", "x", '"FastAPI service"'], elsewhere: ["across teams"] },
      ORIGINAL,
    );
    expect(phrases(merged)).toEqual(["name:Redis:elsewhere", "ai:improving reliability:nowhere", "ai:across teams:elsewhere"]);
  });

  it("returns the rule issues unchanged when the AI check was skipped", () => {
    expect(mergeAiFindings([rule], null, ORIGINAL)).toEqual([rule]);
  });

  it("is red if anything is nowhere, amber if only elsewhere, green otherwise", () => {
    expect(bulletStatus([])).toBe("verified");
    expect(bulletStatus([rule])).toBe("check");
    expect(bulletStatus([rule, { ...rule, where: "nowhere" }])).toBe("unsupported");
  });
});
