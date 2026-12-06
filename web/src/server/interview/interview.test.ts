import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { InterviewQuestionsOutput, InterviewScoreOutput } from "@/server/llm/schemas";

import { buildTopics, type InterviewTopic } from "./topics";
import { normalizeForQuote, verifyQuestions, verifyScore } from "./verify";

const JOB = { title: "Backend Engineer", company: "Example" };

describe("buildTopics", () => {
  it("lists gaps, then posting must-haves off the skill list, then strengths, and always the role", () => {
    const topics = buildTopics({
      job: { ...JOB, skills: ["Python", "Kubernetes", "AWS", "Go"] },
      mustHave: [
        { item: "5+ years of Kubernetes in production", quote: "5+ years running Kubernetes in production" },
        { item: "Experience leading incident reviews", quote: "you have led incident reviews" },
        { item: "Python", quote: "strong Python" },
      ],
      heldSkills: ["python", "Go"],
    });
    expect(topics.map((t) => [t.id, t.kind, t.label])).toEqual([
      ["t1", "gap", "Kubernetes"],
      ["t2", "gap", "AWS"],
      ["t3", "requirement", "Experience leading incident reviews"],
      ["t4", "strength", "Python"],
      ["t5", "strength", "Go"],
      ["role", "role", "Backend Engineer at Example"],
    ]);
    // A must-have line gives its skill the posting's own words.
    expect(topics[0].quote).toBe("5+ years running Kubernetes in production");
    expect(topics[1].quote).toBeNull();
  });

  it("caps each kind and works for a job with no skills and no decoding", () => {
    const many = buildTopics({
      job: { ...JOB, skills: ["Python", "Kubernetes", "AWS", "Go", "Rust", "Java", "SQL", "React", "Docker", "Kafka"] },
      mustHave: Array.from({ length: 6 }, (_, i) => ({ item: `Requirement number ${i}`, quote: "" })),
      heldSkills: ["Python", "Go", "SQL", "React"],
    });
    expect(many.filter((t) => t.kind === "gap")).toHaveLength(4);
    expect(many.filter((t) => t.kind === "requirement")).toHaveLength(4);
    expect(many.filter((t) => t.kind === "requirement")[0].quote).toBeNull();
    expect(many.filter((t) => t.kind === "strength")).toHaveLength(3);
    expect(many.length).toBeLessThanOrEqual(12);

    expect(buildTopics({ job: { ...JOB, skills: [] }, mustHave: [{ item: "  ", quote: "" }], heldSkills: [] })).toEqual([
      { id: "role", kind: "role", label: "Backend Engineer at Example", quote: null },
    ]);
  });
});

const TOPICS: InterviewTopic[] = [
  { id: "t1", kind: "gap", label: "Kubernetes", quote: null },
  { id: "role", kind: "role", label: "Backend Engineer at Example", quote: null },
];
const q = (topic: string, question: string, extra: Partial<InterviewQuestionsOutput["questions"][number]> = {}) => ({
  topic,
  question,
  why: "To see how you work.",
  tip: "Use a real example.",
  ...extra,
});

describe("verifyQuestions", () => {
  it("keeps questions on known topics, drops repeats, links and a third question on one topic, and numbers them", () => {
    const out = verifyQuestions(
      {
        questions: [
          q("t1", "How would you learn Kubernetes?"),
          q("t9", "A question on a topic code never listed?"),
          q("t1", "how would you learn  kubernetes"),
          q("t1", "See https://example.com and tell me more?"),
          q("t1", "What is closest to Kubernetes in your past work?", { why: "<b>bold</b>", tip: "  " }),
          q("t1", "A third Kubernetes question?"),
          q(" role ", "Why this role?"),
        ],
      },
      TOPICS,
    );
    expect(out.questions).toEqual([
      { id: "q1", topicId: "t1", question: "How would you learn Kubernetes?", why: "To see how you work.", tip: "Use a real example." },
      { id: "q2", topicId: "t1", question: "What is closest to Kubernetes in your past work?", why: null, tip: null },
      { id: "q3", topicId: "role", question: "Why this role?", why: "To see how you work.", tip: "Use a real example." },
    ]);
    expect(out.removed).toBe(4);
  });

  it("stops at eight questions", () => {
    const topics = Array.from({ length: 6 }, (_, i) => ({ id: `t${i + 1}`, kind: "gap" as const, label: `S${i}`, quote: null }));
    const many = topics.flatMap((t) => [q(t.id, `First on ${t.label}?`), q(t.id, `Second on ${t.label}?`)]);
    const out = verifyQuestions({ questions: many }, topics);
    expect(out.questions).toHaveLength(8);
    expect(out.removed).toBe(4);
  });
});

describe("verifyScore", () => {
  const answer = "At my last job I moved our API to containers. It cut deploy time from 40 to 5 minutes, which the team “loved”.";
  const output = (feedback: InterviewScoreOutput["feedback"], follow_up: string | null = "What broke first?"): InterviewScoreOutput => ({
    relevance: 4,
    specifics: 5,
    structure: 3,
    feedback,
    follow_up,
  });

  it("keeps feedback whose quote is in the answer (ignoring case, curly quotes and edge punctuation) and adds up the total", () => {
    const out = verifyScore(
      output([
        { kind: "strength", quote: "It cut deploy time from 40 to 5 minutes.", comment: "A clear, measured result." },
        { kind: "strength", quote: 'which the team "LOVED"', comment: "Shows impact on others." },
        { kind: "improve", quote: "we migrated to Kubernetes", comment: "Not something the answer says." },
        { kind: "improve", quote: "API", comment: "Too short to check." },
        { kind: "improve", quote: "moved our API to containers", comment: "Read <a href=x>this</a>." },
      ]),
      answer,
    );
    expect(out.feedback.map((f) => f.comment)).toEqual(["A clear, measured result.", "Shows impact on others."]);
    expect(out.removed).toBe(3);
    expect(out.scores).toEqual({ relevance: 4, specifics: 5, structure: 3 });
    expect(out.total).toBe(12);
    expect(out.followUp).toBe("What broke first?");
  });

  it("keeps at most four items and drops an empty or linked follow-up", () => {
    const five = Array.from({ length: 5 }, () => ({ kind: "strength" as const, quote: "moved our API to containers", comment: "Good." }));
    const out = verifyScore(output(five, "Read www.example.com first?"), answer);
    expect(out.feedback).toHaveLength(4);
    expect(out.removed).toBe(1);
    expect(out.followUp).toBeNull();
    expect(verifyScore(output([], null), answer).followUp).toBeNull();
  });

  it("normalizes text for the quote check", () => {
    expect(normalizeForQuote("  “Hello,”  World… ")).toBe("hello,\" world");
  });
});
