import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { DECODER } from "./config";
import { DECODED_SUMMARY_SQL, DECODING_DETAIL_SQL, toDecodedSummary, toJobDecoding } from "./result";

const shared = JSON.parse(readFileSync(path.join(process.cwd(), "..", "shared", "decoder.json"), "utf8"));

describe("decoder config", () => {
  it("matches shared/decoder.json, which the pipeline reads", () => {
    expect(DECODER).toEqual(shared);
  });

  it("gives every signal a label and a known tone", () => {
    for (const s of DECODER.signals) {
      expect(s.label.length).toBeGreaterThan(0);
      expect(["caution", "plus", "info"]).toContain(s.tone);
    }
  });
});

describe("decoder SQL", () => {
  it("reads one job's decoding through a scalar subquery (no GROUP BY change for callers)", () => {
    for (const sql of [DECODED_SUMMARY_SQL, DECODING_DETAIL_SQL]) {
      expect(sql).toContain("FROM job_decodings jd WHERE jd.job_id = j.id");
      expect(sql).not.toMatch(/GROUP BY/i);
    }
  });
});

const summaryRow = {
  kinds: ["fast_paced", "retired_kind", "on_call"],
  salary_min: null,
  salary_max: null,
  salary_currency: null,
  salary_period: null,
  estimate_low: "110000",
  estimate_high: "140000",
  estimate_currency: "USD",
  estimate_n: "7",
};

describe("toDecodedSummary", () => {
  it("labels known signals in the shared order and keeps the estimate when no salary is stated", () => {
    expect(toDecodedSummary(summaryRow)).toEqual({
      signals: [
        { kind: "on_call", label: "On-call", tone: "caution" },
        { kind: "fast_paced", label: "Fast-paced", tone: "caution" },
      ],
      statedSalary: null,
      estimate: { low: 110000, high: 140000, currency: "USD", n: 7 },
    });
  });

  it("prefers the stated salary over an estimate", () => {
    const out = toDecodedSummary({ ...summaryRow, salary_min: 90000, salary_max: null, salary_currency: "CAD", salary_period: "year" });
    expect(out?.statedSalary).toEqual({ min: 90000, max: null, currency: "CAD", period: "year" });
    expect(out?.estimate).toBeNull();
  });

  it("returns null for a job that is not decoded or a malformed row", () => {
    expect(toDecodedSummary(null)).toBeNull();
    expect(toDecodedSummary({ kinds: "on_call" })).toBeNull();
  });
});

const detailRow = {
  result: {
    mustHave: [{ item: "5+ years of Python", quote: "5+ years of Python" }],
    niceToHave: [],
    signals: [{ kind: "visa_sponsorship", quote: "We sponsor visas" }],
    salary: null,
    dropped: 2,
  },
  model: "gemini-test",
  decoded_at: "2026-12-06T03:00:00Z",
  estimate_low: 110000,
  estimate_high: 140000,
  estimate_currency: "USD",
  estimate_n: 7,
  estimate_basis: "same role type and country",
};

describe("toJobDecoding", () => {
  it("maps the stored decoding with quotes, labels and the estimate basis", () => {
    expect(toJobDecoding(detailRow)).toEqual({
      mustHave: [{ item: "5+ years of Python", quote: "5+ years of Python" }],
      niceToHave: [],
      signals: [{ kind: "visa_sponsorship", label: "Visa sponsorship", tone: "plus", quote: "We sponsor visas" }],
      statedSalary: null,
      estimate: { low: 110000, high: 140000, currency: "USD", n: 7, basis: "same role type and country" },
      dropped: 2,
      model: "gemini-test",
      decodedAt: "2026-12-06T03:00:00.000Z",
    });
  });

  it("drops the estimate when a salary is stated and rejects malformed rows", () => {
    const salary = { min: 50, max: 60, currency: "USD", period: "hour", quote: "$50-60/hour" };
    expect(toJobDecoding({ ...detailRow, result: { ...detailRow.result, salary } })?.estimate).toBeNull();
    expect(toJobDecoding({ ...detailRow, result: { mustHave: "x" } })).toBeNull();
    expect(toJobDecoding(null)).toBeNull();
  });
});
